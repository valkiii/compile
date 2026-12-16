/**
 * Extra Hard (deep search), fair mode (hidden cards guessed) and the move review.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { GameState, PlayedCard } from '../types';
import { installLocalStorageShim, seedProtocols, loadGameModules } from './helpers/headlessGame';

let start: GameState;

beforeAll(async () => {
    installLocalStorageShim();
    seedProtocols(['fire', 'water', 'death', 'hate', 'metal', 'speed']);
    const { stateManager } = await loadGameModules();
    const s = stateManager.createInitialState(['Fire', 'Water', 'Death'], ['Hate', 'Metal', 'Speed'], true, 'player');
    start = { ...stateManager.recalculateAllLaneValues(s), phase: 'action', turn: 'player' };
});

const names = (cards: { protocol: string; value: number }[]) => cards.map(c => `${c.protocol}-${c.value}`).sort();

describe('hideUnknownInfo', () => {
    it('re-deals the hidden hand from the unseen cards and keeps ids, own hand and card totals', async () => {
        const { hideUnknownInfo } = await import('../logic/ai/hard/hiddenInfo');
        const fair = hideUnknownInfo(start, 'opponent');

        expect(fair.player.hand.map(c => c.id)).toEqual(start.player.hand.map(c => c.id));
        expect(names([...fair.player.hand, ...fair.player.deck])).toEqual(names([...start.player.hand, ...start.player.deck]));
        expect(fair.opponent.hand).toEqual(start.opponent.hand);
        expect(names(fair.opponent.deck)).toEqual(names(start.opponent.deck));
    });

    it('keeps revealed hand cards', async () => {
        const { hideUnknownInfo } = await import('../logic/ai/hard/hiddenInfo');
        const revealed: PlayedCard = { ...start.player.hand[0], isRevealed: true };
        const state = { ...start, player: { ...start.player, hand: [revealed, ...start.player.hand.slice(1)] } };
        expect(hideUnknownInfo(state, 'opponent').player.hand[0]).toEqual(revealed);
    });
});

describe('Extra Hard deep search', () => {
    it('returns a legal move and stops near its time limit', async () => {
        const { getHardAI } = await import('../logic/ai/hard');
        const aiTurn = { ...start, turn: 'opponent' as const };
        const t0 = Date.now();
        const move = getHardAI().decide(aiTurn, null, { turns: 5, seesHand: false, timeLimitMs: 300 });
        const elapsed = Date.now() - t0;

        expect(['playCard', 'fillHand']).toContain(move.type);
        if (move.type === 'playCard') expect(aiTurn.opponent.hand.some(c => c.id === move.cardId)).toBe(true);
        expect(elapsed).toBeLessThan(1500); // root moves + the node that was running when time ran out
    });
});

describe('move review', () => {
    it('rates the score gap', async () => {
        const { rateGap } = await import('../logic/ai/hard/moveReview');
        expect(rateGap(500, true)).toBe('best');
        expect(rateGap(5, false)).toBe('best');
        expect(rateGap(30, false)).toBe('good');
        expect(rateGap(100, false)).toBe('inaccuracy');
        expect(rateGap(300, false)).toBe('mistake');
    });

    it('reviews a recorded turn, comparing it with the best move', async () => {
        const { reviewTurn } = await import('../logic/ai/hard/moveReview');
        const review = reviewTurn({ state: start, move: { type: 'fillHand' } }, 1);
        // A full hand cannot refresh: the move is not among the legal ones
        expect(review).toBeNull();

        const card = start.player.hand[0];
        const played = { type: 'playCard' as const, cardId: card.id, laneIndex: 0, isFaceUp: false };
        const r = reviewTurn({ state: start, move: played }, 2)!;
        expect(r.turnNumber).toBe(2);
        expect(r.played).toBe(`${card.protocol}-${card.value} face-down in Fire`);
        expect(['best', 'good', 'inaccuracy', 'mistake']).toContain(r.rating);
        if (r.rating !== 'best') expect(r.reasons.length).toBeGreaterThan(0);
    });
});

describe('Metal-2', () => {
    it('stops the other side, and only them, from playing face-down in its line', async () => {
        const { canPlayCard } = await import('../logic/game/passiveRuleChecker');
        // Opponent's deck holds Metal cards (protocols Hate, Metal, Speed): put its Metal-2 face-up in lane 1.
        const metal2 = [...start.opponent.deck, ...start.opponent.hand].find(c => c.protocol === 'Metal' && c.value === 2)!;
        const lanes = start.opponent.lanes.map((l, i) => (i === 1 ? [{ ...metal2, id: 'metal-2', isFaceUp: true } as PlayedCard] : l));
        const state = { ...start, opponent: { ...start.opponent, lanes } };

        expect(canPlayCard(state, 'player', 1, false, 'Fire').allowed).toBe(false);
        expect(canPlayCard(state, 'player', 0, false, 'Fire').allowed).toBe(true);
        expect(canPlayCard(state, 'opponent', 1, false, 'Hate').allowed).toBe(true);
    });
});
