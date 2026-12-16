/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Player-chosen settings for the Hard and Extra Hard computer (kept in localStorage).
 */

const KEY = 'compile_ai_settings';

// Measured vs Hard (AI sees the hand): 4 turns won 51 of 80 games, 3 turns 16 of 40 (a search
// ending on its own move is too optimistic), 5 turns 16 of 40 (the 1.5 s limit cuts it short).
export const LOOKAHEAD_CHOICES = [3, 4] as const;

export interface AISettings {
    /** Extra Hard: turns looked ahead (its move, your reply, its move, ...). */
    lookahead: number;
    /** Hard / Extra Hard: may the computer use your real hand and the deck order? */
    aiSeesHand: boolean;
}

const DEFAULTS: AISettings = { lookahead: 4, aiSeesHand: true };

let current: AISettings = (() => {
    try {
        const saved = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
        return LOOKAHEAD_CHOICES.includes(saved.lookahead) ? saved : { ...saved, lookahead: DEFAULTS.lookahead };
    } catch {
        return DEFAULTS;
    }
})();

export function getAISettings(): AISettings {
    return current;
}

export function setAISettings(next: Partial<AISettings>): AISettings {
    current = { ...current, ...next };
    try {
        localStorage.setItem(KEY, JSON.stringify(current));
    } catch {
        // private mode: settings last for this visit only
    }
    return current;
}

const LABELS: Record<string, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard', extra_hard: 'Extra Hard' };

export function difficultyLabel(difficulty: string): string {
    return LABELS[difficulty] ?? difficulty;
}
