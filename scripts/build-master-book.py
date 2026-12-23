#!/usr/bin/env python3
"""Rebuilds data/openings/master-book.txt: every position that at least MIN_GAMES
games of the lichess broadcasts (over-the-board events) reached in their first
20 moves, however they got there. Reviews label a move Book when the position
before it and the one after it are both on the list.

    pip install pyarrow chess
    python3 scripts/build-master-book.py <folder with the .parquet files>

The files (about 1.2 GB) are the `data` folder of
https://huggingface.co/datasets/Lichess/tournament-chess-games (CC BY-SA 4.0).
The cutoff was chosen on half of 1,005 games labelled by chess.com and checked on the other half.
"""
import collections
import glob
import os
import re
import sys
from multiprocessing import Pool

import chess
import pyarrow.parquet as pq

MIN_GAMES = 50
PLIES = 40
# A line this rare can't matter to a position's total.
MIN_LINE = 3
OUT = os.path.join(os.path.dirname(__file__), '..', 'data', 'openings', 'master-book.txt')
NOT_MOVES = re.compile(r'\{[^}]*\}|\([^()]*\)|\$\d+|\d+\.+|[?!]+|1-0|0-1|1/2-1/2|\*')


def openings(path):
    table = pq.read_table(path, columns=['movetext', 'Variant'])
    for text, variant in zip(table['movetext'].to_pylist(), table['Variant'].to_pylist()):
        if variant == 'Standard' and text:
            moves = NOT_MOVES.sub(' ', text[:6000]).split()[:PLIES]
            if len(moves) >= 10:
                yield ' '.join(moves)


def read(path):
    return collections.Counter(openings(path))


def position_key(board):
    """The FEN without move counters, as chess.js writes it (en passant only when it can be played)."""
    return ' '.join(board.fen().split(' ')[:4])


def count(lines):
    """Games per position for (moves, games) sorted by moves, so neighbours share their start."""
    totals = collections.Counter()

    def walk(board, group, ply):
        games = sum(n for _, n in group)
        if games < MIN_LINE:
            return
        totals[position_key(board)] += games
        by_move = collections.defaultdict(list)
        for moves, n in group:
            if ply < len(moves):
                by_move[moves[ply]].append((moves, n))
        for san, rest in by_move.items():
            try:
                board.push_san(san)
            except ValueError:
                continue
            walk(board, rest, ply + 1)
            board.pop()

    first = lines[0][0][:2]
    board = chess.Board()
    try:
        for san in first:
            board.push_san(san)
    except ValueError:
        return totals
    walk(board, lines, 2)
    return totals


def main():
    paths = sorted(glob.glob(os.path.join(sys.argv[1], '**', '*.parquet'), recursive=True), key=os.path.getsize, reverse=True)
    games = collections.Counter()
    totals = collections.Counter()
    with Pool(min(8, os.cpu_count() or 1)) as pool:
        for part in pool.imap_unordered(read, paths):
            games.update(part)
        groups = collections.defaultdict(list)
        for line, n in games.items():
            moves = line.split(' ')
            groups[tuple(moves[:2])].append((moves, n))
        for part in pool.imap_unordered(count, sorted(groups.values(), key=len, reverse=True)):
            totals.update(part)
    # Each group starts after two half-moves: add the positions before that.
    start = chess.Board()
    totals[position_key(start)] = sum(games.values())
    first_moves = collections.Counter()
    for (san, _), group in groups.items():
        first_moves[san] += sum(n for _, n in group)
    for san, n in first_moves.items():
        try:
            start.push_san(san)
        except ValueError:
            continue
        totals[position_key(start)] += n
        start.pop()
    book = sorted(key for key, n in totals.items() if n >= MIN_GAMES)
    with open(OUT, 'w') as out:
        out.write('\n'.join(book) + '\n')
    print(f'{sum(games.values())} games in {len(paths)} files, {len(book)} book positions')


if __name__ == '__main__':
    main()
