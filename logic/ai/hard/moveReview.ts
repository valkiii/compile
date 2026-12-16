/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Move review for games against Hard / Extra Hard: before each of the human's turns the
 * position is saved; after the game the Hard AI looks at it from the human's side (fairly:
 * the computer's hand and the deck order are guessed) and compares the chosen move with
 * the best one it finds, with a short reason built from what the two moves change.
 *
 * Only the main choice of a turn is reviewed: which card, which lane, face-up or
 * face-down, or refresh. Effect targets are not.
 */

import { AIAction, GameState, Player } from '../../../types';
import { getHardAI } from '../hard';
import { SearchLine } from './DeepSearch';
import { hideUnknownInfo } from './hiddenInfo';

export interface RecordedTurn {
    state: GameState;
    move: AIAction;
}

export type ReviewRating = 'best' | 'good' | 'inaccuracy' | 'mistake';

export interface TurnReview {
    turnNumber: number;
    played: string;
    best: string;
    rating: ReviewRating;
    reasons: string[];
}

const ME: Player = 'player';
const THEM: Player = 'opponent';
const REVIEW_TIME_MS = 2000;

let recorded: RecordedTurn[] = [];

export function startReviewRecording(): void {
    recorded = [];
}

export function recordPlayerTurn(state: GameState, move: AIAction): void {
    recorded.push({ state, move });
}

export function getRecordedTurns(): RecordedTurn[] {
    return recorded;
}

export const sameMove = (a: AIAction, b: AIAction): boolean => {
    if (a.type === 'playCard' && b.type === 'playCard') {
        return a.cardId === b.cardId && a.laneIndex === b.laneIndex && a.isFaceUp === b.isFaceUp;
    }
    return a.type === b.type;
};

export function describeMove(state: GameState, move: AIAction): string {
    if (move.type === 'fillHand') return 'Refresh (draw up to 5)';
    if (move.type === 'playCard') {
        const card = state[ME].hand.find(c => c.id === move.cardId);
        const name = card ? `${card.protocol}-${card.value}` : 'a card';
        return `${name} ${move.isFaceUp ? 'face-up' : 'face-down'} in ${state[ME].protocols[move.laneIndex]}`;
    }
    return move.type;
}

/** Score gap (evaluator points) -> rating. One lane lead is worth 30-90 points, a compile threat 250+. */
export function rateGap(gap: number, isBest: boolean): ReviewRating {
    if (isBest || gap < 15) return 'best';
    if (gap < 60) return 'good';
    if (gap < 200) return 'inaccuracy';
    return 'mistake';
}

interface Features {
    compiled: boolean[];
    theirCompiled: boolean[];
    ready: number[];        // my uncompiled lanes at 10+ and ahead: compile next turn
    threats: number[];      // their lanes at 10+ and ahead of me: they compile next turn
    leads: number;
    ledLanes: number[];
    progress: number;       // my points toward 10 in uncompiled lanes
    theirProgress: number;  // their points toward 10 in uncompiled lanes
    handValue: number;      // values of the cards I keep in hand
}

function features(s: GameState): Features {
    const me = s[ME];
    const them = s[THEM];
    const lanes = [0, 1, 2];
    return {
        compiled: me.compiled,
        theirCompiled: them.compiled,
        ready: lanes.filter(i => !me.compiled[i] && me.laneValues[i] >= 10 && me.laneValues[i] > them.laneValues[i]),
        threats: lanes.filter(i => them.laneValues[i] >= 10 && them.laneValues[i] > me.laneValues[i]),
        leads: lanes.filter(i => me.laneValues[i] > them.laneValues[i]).length,
        ledLanes: lanes.filter(i => me.laneValues[i] > them.laneValues[i]),
        progress: lanes.reduce((sum, i) => sum + (me.compiled[i] ? 0 : Math.min(me.laneValues[i], 10)), 0),
        theirProgress: lanes.reduce((sum, i) => sum + (them.compiled[i] ? 0 : Math.min(them.laneValues[i], 10)), 0),
        handValue: me.hand.reduce((sum, c) => sum + c.value, 0),
    };
}

/** Short reasons why `best` beats `mine`, most important first (at most two). */
export function explain(state: GameState, best: SearchLine, mine: SearchLine): string[] {
    const theirName = (i: number) => state[THEM].protocols[i];
    const myName = (i: number) => state[ME].protocols[i];
    const bA = features(best.after);
    const mA = features(mine.after);
    const bR = features(best.afterReply ?? best.after);
    const mR = features(mine.afterReply ?? mine.after);
    const reasons: string[] = [];

    const newCompile = [0, 1, 2].find(i => mR.theirCompiled[i] && !bR.theirCompiled[i] && !state[THEM].compiled[i]);
    if (newCompile !== undefined) {
        reasons.push(`Your move let the opponent compile ${theirName(newCompile)} on their turn.`);
    }
    const threat = mR.threats.find(i => !bR.threats.includes(i));
    if (threat !== undefined) {
        reasons.push(`After your move and their best reply, their ${theirName(threat)} is at 10+ and ready to compile.`);
    }
    const ready = bR.ready.find(i => !mR.ready.includes(i));
    if (ready !== undefined) {
        reasons.push(`The better move keeps your ${myName(ready)} at 10+ and ahead even after their reply, so you compile next turn.`);
    }
    if (state.useControlMechanic && bR.leads >= 2 && mR.leads < 2) {
        reasons.push('The better move keeps you ahead in 2 lanes, which wins Control.');
    }
    const lead = bR.ledLanes.find(i => !mR.ledLanes.includes(i));
    if (lead !== undefined) {
        reasons.push(`The better move leaves you ahead in ${myName(lead)}, even after their reply.`);
    }
    const slower = mR.theirProgress - bR.theirProgress;
    if (slower >= 2) {
        reasons.push(`It keeps the opponent ${slower} points further from compiling.`);
    }
    if (mine.move.type === 'fillHand' && best.move.type === 'playCard') {
        reasons.push('Refreshing spent your turn without adding anything to the board.');
    } else if (best.move.type === 'fillHand' && mine.move.type === 'playCard') {
        reasons.push('Your hand was running thin: refreshing to 5 cards set up stronger turns.');
    }
    if (mine.move.type === 'playCard' && !mine.move.isFaceUp && best.move.type === 'playCard'
        && best.move.cardId === mine.move.cardId && best.move.isFaceUp) {
        reasons.push('Face-up it also counts its full value and triggers its effect.');
    }
    const extra = bA.progress - mA.progress;
    if (extra >= 2) {
        reasons.push(`It adds ${extra} more points toward compiling.`);
    }
    const saved = bA.handValue - mA.handValue;
    if (saved >= 2 && best.move.type === 'playCard' && mine.move.type === 'playCard') {
        reasons.push('It keeps your stronger cards in hand for later turns.');
    }
    if (reasons.length === 0) {
        reasons.push('A small positional edge: slightly better lane values and options for your next turn.');
    }
    return reasons.slice(0, 2);
}

/** Review one saved turn (synchronous: about 0.1-0.5 s). Null when the move cannot be compared. */
export function reviewTurn(turn: RecordedTurn, turnNumber: number): TurnReview | null {
    const view = hideUnknownInfo(turn.state, ME);
    const lines = getHardAI().analyse(view, ME, 2, REVIEW_TIME_MS, m => sameMove(m, turn.move));
    const best = lines[0];
    const mine = lines.find(l => sameMove(l.move, turn.move));
    if (!best || !mine) return null;

    const isBest = sameMove(best.move, mine.move);
    const rating = rateGap(best.score - mine.score, isBest);
    return {
        turnNumber,
        played: describeMove(turn.state, turn.move),
        best: describeMove(turn.state, best.move),
        rating,
        reasons: rating === 'best' ? [] : explain(turn.state, best, mine),
    };
}
