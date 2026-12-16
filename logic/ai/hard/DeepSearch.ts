/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * DeepSearch - looks several turns ahead for a top-level move (Extra Hard, move review).
 *
 * Turn 1 is our move, turn 2 the other side's reply, turn 3 our next move, and so on.
 * Trying every line explodes, so each turn only follows the `width` most promising
 * moves (beam search). For the other side's turn we take the average of their `width` most
 * dangerous replies; as in Hard, a reply node blends that with the position before the reply
 * (we don't fully trust our model of the other player).
 *
 * Deeper searches run one after another while time remains (iterative deepening):
 * when the deadline hits mid-search, the result of the last finished depth is used.
 */

import { AIAction, GameState, Player } from '../../../types';
import { Evaluator } from './Evaluator';
import { MoveGenerator } from './MoveGenerator';
import { ActionDecider, Simulator } from './Simulator';
import { ModeContext } from './types';

class TimeUp extends Error {}

export interface SearchLine {
    move: AIAction;
    /** Value of the line from the searching side's point of view. */
    score: number;
    /** Position right after the move. */
    after: GameState;
    /** Position after the other side's most dangerous reply (when looked at). */
    afterReply?: GameState;
}

export interface SearchOptions {
    turns: number;          // 2 = our move + their reply (like Hard)
    width: number;          // moves followed per turn
    deadline: number;       // Date.now() limit
    /** Root moves that must be fully searched even outside the best `width` (move review). */
    mustSearch?: (move: AIAction) => boolean;
}

const other = (p: Player): Player => (p === 'opponent' ? 'player' : 'opponent');

export class DeepSearch {
    constructor(
        private readonly simulator: Simulator,
        private readonly evaluator: Evaluator,
        private readonly moveGenerator: MoveGenerator,
        private readonly decider: ActionDecider,
        private readonly maxCandidates: number,
    ) {}

    /** All root moves, best first. Searched lines carry their deep score; the rest their immediate one. */
    search(state: GameState, side: Player, ctx: ModeContext, opts: SearchOptions): SearchLine[] {
        this.deadline = Infinity; // the root moves are always all scored
        const root = this.expand(state, side, ctx, true).sort((a, b) => b.score - a.score);
        this.deadline = opts.deadline;
        const searched = root.filter((l, i) => i < opts.width || opts.mustSearch?.(l.move));
        let finished: Map<SearchLine, { score: number; afterReply?: GameState }> | null = null;

        for (let turns = 2; turns <= opts.turns; turns++) {
            try {
                const results = new Map<SearchLine, { score: number; afterReply?: GameState }>();
                for (const line of searched) {
                    results.set(line, this.replyNode(line.after, side, ctx, turns - 1, opts));
                }
                finished = results;
            } catch (e) {
                if (!(e instanceof TimeUp)) throw e;
                break;
            }
        }

        this.deadline = Infinity;
        if (!finished) return root;
        const searchedLines: SearchLine[] = [];
        const rest: SearchLine[] = [];
        for (const l of root) {
            const r = finished.get(l);
            if (r) searchedLines.push({ ...l, score: r.score, afterReply: r.afterReply });
            else rest.push(l);
        }
        return [...searchedLines.sort((a, b) => b.score - a.score), ...rest];
    }

    /** The other side moves: the average of their most dangerous replies. */
    private replyNode(state: GameState, side: Player, ctx: ModeContext, turnsLeft: number, opts: SearchOptions): { score: number; afterReply?: GameState } {
        const here = this.evaluator.evaluate(state, ctx);
        if (turnsLeft <= 0 || state.winner) return { score: here };
        const replies = this.expand(state, other(side), ctx)
            .sort((a, b) => a.score - b.score)
            .slice(0, opts.width);
        if (replies.length === 0) return { score: here };

        let total = 0;
        let worst = Infinity;
        let worstState: GameState | undefined;
        for (const reply of replies) {
            const v = this.ourNode(reply.after, side, ctx, turnsLeft - 1, opts);
            total += v;
            if (v < worst) {
                worst = v;
                worstState = reply.after;
            }
        }
        // Average of their most dangerous replies: assuming the single worst one every time
        // made the search too cautious (measured: Extra Hard then only drew level with Hard).
        return { score: (here + total / replies.length) / 2, afterReply: worstState };
    }

    /** Our move: we take the best of our most promising moves. */
    private ourNode(state: GameState, side: Player, ctx: ModeContext, turnsLeft: number, opts: SearchOptions): number {
        if (turnsLeft <= 0 || state.winner) return this.evaluator.evaluate(state, ctx);
        const moves = this.expand(state, side, ctx)
            .sort((a, b) => b.score - a.score)
            .slice(0, opts.width);
        if (moves.length === 0) return this.evaluator.evaluate(state, ctx);
        let best = -Infinity;
        for (const m of moves) {
            best = Math.max(best, this.replyNode(m.after, side, ctx, turnsLeft - 1, opts).score);
        }
        return best;
    }

    /**
     * Every move `mover` can make here, simulated and scored from ctx.perspective's view.
     * At the root the real state is used as is (its compile phase is already over).
     * Pending interrupts for the mover are settled first; a mandatory compile is the only move.
     */
    private expand(state: GameState, mover: Player, ctx: ModeContext, root = false): SearchLine[] {
        // Settle interrupts left for the mover (e.g. a forced discard) before their real turn.
        let s = state;
        for (let i = 0; i < 3 && s.actionRequired && (s.actionRequired as { actor?: Player }).actor === mover; i++) {
            s = this.simulator.simulate(s, this.decider.decideForState(s, mover), mover, this.decider).state;
        }
        // Whatever is still pending belongs to a cascade the simulator gave up on: drop it.
        s = { ...s, actionRequired: null, turn: mover };

        if (root) s = state;
        const compile = root ? [] : this.compileLanes(s, mover).map(laneIndex => ({ type: 'compile', laneIndex }) as AIAction);
        const moves = compile.length > 0 ? compile : this.moveGenerator.generateTopLevel(s, mover);

        const lines: SearchLine[] = [];
        for (const move of moves.slice(0, this.maxCandidates)) {
            this.checkTime();
            try {
                const after = this.simulator.simulate(s, move, mover, this.decider).state;
                // The game refused the play (e.g. face-down against Metal-2): not a real option.
                if (move.type === 'playCard' && after[mover].hand.some(c => c.id === move.cardId)) continue;
                lines.push({ move, score: this.evaluator.evaluate(after, ctx), after });
            } catch {
                // a move the simulator cannot play is simply not considered
            }
        }
        return lines;
    }

    private deadline = Infinity;
    private checkTime(): void {
        if (Date.now() > this.deadline) throw new TimeUp();
    }

    private compileLanes(s: GameState, p: Player): number[] {
        const me = s[p];
        const them = s[other(p)];
        if (me.cannotCompile) return [];
        return [0, 1, 2].filter(i => me.laneValues[i] >= 10 && me.laneValues[i] > them.laneValues[i]);
    }
}
