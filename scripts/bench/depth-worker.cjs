// For the depth benchmark (src/analysis/depth.benchmark.test.ts). Like engine-worker.cjs,
// but keeps the hash between searches unless told to clear it (the app's review engines do).
// Receives { fen, depth, clear }, replies with the raw UCI lines and the search's time.
const { parentPort } = require('node:worker_threads')
let lines = []
let pending = null
let started = 0
const sf = require('stockfish')('lite-single', (line) => {
  if (!pending) return
  lines.push(line)
  if (line.startsWith('bestmove')) {
    parentPort.postMessage({ lines, ms: Date.now() - started })
    pending = null
  }
})
sf.processCommand('setoption name Hash value 32')
sf.processCommand('setoption name MultiPV value 2')
parentPort.on('message', (job) => {
  pending = job
  lines = []
  if (job.clear) sf.processCommand('ucinewgame')
  sf.processCommand(`position fen ${job.fen}`)
  started = Date.now()
  sf.processCommand(job.nodes ? `go nodes ${job.nodes}` : `go depth ${job.depth}`)
})
