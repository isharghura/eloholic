/// <reference lib="webworker" />
// Runs Maia-3 with onnxruntime-web (wasm backend) off the main thread.
import * as ort from 'onnxruntime-web/wasm'
import { decodePrediction, fenToTokens, MOVE_VOCAB, type MaiaPrediction } from './encode'
import { MAIA_CACHE, MAIA_MODELS, type MaiaModel } from './models'

export type MaiaRequest =
  | { type: 'load'; model: MaiaModel }
  | { type: 'predict'; id: number; items: { fen: string; eloSelf: number; eloOppo: number }[] }

export type MaiaResponse =
  | { type: 'progress'; loaded: number; total: number }
  | { type: 'ready'; model: MaiaModel; fromCache: boolean }
  | { type: 'result'; id: number; predictions: MaiaPrediction[] }
  | { type: 'error'; id?: number; message: string }

// The runtime wasm is emitted by Vite as a same-origin asset (needed under COEP).
// One thread is plenty for a single position and leaves the cores to Stockfish.
ort.env.wasm.numThreads = 1

let session: ort.InferenceSession | null = null
let loaded: MaiaModel | null = null
const post = (m: MaiaResponse) => self.postMessage(m)

async function download(model: MaiaModel): Promise<{ bytes: ArrayBuffer; fromCache: boolean }> {
  const { url, bytes: expected } = MAIA_MODELS[model]
  const cache = await caches.open(MAIA_CACHE)
  const hit = await cache.match(url)
  if (hit) return { bytes: await hit.arrayBuffer(), fromCache: true }

  const res = await fetch(url).catch(() => {
    throw new Error("Couldn't download the Maia model. Check your connection and try again.")
  })
  if (!res.ok || !res.body) throw new Error(`Model download failed (${res.status})`)
  const total = Number(res.headers.get('content-length')) || expected
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let received = 0
  let lastPost = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    received += value.length
    if (received - lastPost > 256 * 1024) {
      lastPost = received
      post({ type: 'progress', loaded: received, total })
    }
  }
  const buf = new Uint8Array(received)
  let offset = 0
  for (const c of chunks) {
    buf.set(c, offset)
    offset += c.length
  }
  await cache.put(url, new Response(buf, { headers: { 'Content-Type': 'application/octet-stream' } }))
  return { bytes: buf.buffer, fromCache: false }
}

async function load(model: MaiaModel) {
  if (loaded === model && session) return post({ type: 'ready', model, fromCache: true })
  await session?.release()
  session = null
  const { bytes, fromCache } = await download(model)
  // 'basic': fuller graph optimisation trips a layer-norm fusion bug with the fp16 exports.
  session = await ort.InferenceSession.create(new Uint8Array(bytes), { graphOptimizationLevel: 'basic' })
  loaded = model
  post({ type: 'ready', model, fromCache })
}

async function predict(id: number, items: { fen: string; eloSelf: number; eloOppo: number }[]) {
  if (!session) throw new Error('Maia is not loaded')
  const n = items.length
  const tokens = new Float32Array(n * 768)
  items.forEach((it, i) => fenToTokens(it.fen, tokens, i * 768))
  const out = await session.run({
    tokens: new ort.Tensor('float32', tokens, [n, 64, 12]),
    elo_self: new ort.Tensor('float32', Float32Array.from(items, (it) => it.eloSelf), [n]),
    elo_oppo: new ort.Tensor('float32', Float32Array.from(items, (it) => it.eloOppo), [n]),
  })
  const moves = out.logits_move.data as Float32Array
  const values = out.logits_value.data as Float32Array
  const predictions = items.map((it, i) =>
    decodePrediction(it.fen, moves.subarray(i * MOVE_VOCAB, (i + 1) * MOVE_VOCAB), values.subarray(i * 3, i * 3 + 3)),
  )
  post({ type: 'result', id, predictions })
}

// Requests are handled strictly in order, so a predict never races a model switch.
let chain: Promise<unknown> = Promise.resolve()
self.onmessage = (e: MessageEvent<MaiaRequest>) => {
  const msg = e.data
  chain = chain.then(async () => {
    try {
      if (msg.type === 'load') await load(msg.model)
      else await predict(msg.id, msg.items)
    } catch (err) {
      post({ type: 'error', id: msg.type === 'predict' ? msg.id : undefined, message: (err as Error).message })
    }
  })
}
