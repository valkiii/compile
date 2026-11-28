/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Death-4 ("Delete 1 value 0 or 1 face-up card") targets cards on BOTH sides, and a
 * game-winning compile keeps the board it wiped (shown on the Results screen).
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { EffectContext, GameState, PlayedCard, Player } from '../types';
import { installLocalStorageShim, seedProtocols, loadGameModules } from './helpers/headlessGame';

let mods: Awaited<ReturnType<typeof loadGameModules>>;
let run: typeof import('../logic/customProtocols/effectInterpreter').executeCustomEffect;
let isCardTargetable: typeof import('../utils/targeting').isCardTargetable;
let realCard: (protocol: string, value: number, faceUp?: boolean) => PlayedCard;

beforeAll(async () => {
    installLocalStorageShim();
    seedProtocols(['Envy', 'Hate', 'Death', 'Life', 'War', 'Psychic', 'Fire']);
    mods = await loadGameModules();
    run = (await import('../logic/customProtocols/effectInterpreter')).executeCustomEffect;
    isCardTargetable = (await import('../utils/targeting')).isCardTargetable;
    const { getAllCustomProtocolCards } = await import('../logic/customProtocols/cardFactory');
    const all = getAllCustomProtocolCards();
    let n = 0;
    realCard = (protocol, value, faceUp = true) => {
        const def = all.find(c => c.protocol === protocol && c.value === value);
        if (!def) throw new Error(`no card ${protocol}-${value}`);
        return { ...def, id: `${protocol}-${value}-${n++}`, isFaceUp: faceUp } as PlayedCard;
    };
});

function board(player: PlayedCard[][], opponent: PlayedCard[][]): GameState {
    const s = mods.stateManager.createInitialState(['Envy', 'Hate', 'Death'], ['Life', 'War', 'Psychic'], false, 'player');
    return mods.stateManager.recalculateAllLaneValues({
        ...s, phase: 'action', turn: 'player',
        player: { ...s.player, lanes: player },
        opponent: { ...s.opponent, lanes: opponent },
    });
}

const ctx: EffectContext = { cardOwner: 'player', actor: 'player', currentTurn: 'player', opponent: 'opponent', triggerType: 'play' } as EffectContext;

describe('Death-4', () => {
    it("offers face-up uncovered 0/1 cards on both sides, nothing else", () => {
        const death4 = realCard('Death', 4);
        const ownZero = realCard('Envy', 0);
        const oppZero = realCard('Life', 0);
        const oppOne = realCard('War', 1);
        const oppFaceDown = realCard('Psychic', 0, false);
        const coveredOppZero = realCard('Psychic', 1);
        const s = board(
            [[realCard('Envy', 3), ownZero], [realCard('Hate', 1, false)], [death4]],
            [[oppZero], [oppOne], [coveredOppZero, oppFaceDown]],
        );
        const after = run(death4, 2, s, ctx, (death4 as any).customEffects.middleEffects[0]).newState;
        expect(after.actionRequired?.type).toBe('select_cards_to_delete');

        const targetable = (['player', 'opponent'] as Player[])
            .flatMap(p => after[p].lanes.flat())
            .filter(c => isCardTargetable(c, after))
            .map(c => c.id)
            .sort();
        expect(targetable).toEqual([ownZero.id, oppZero.id, oppOne.id].sort());
    });
});

describe('Winning compile', () => {
    it('keeps the board from before the compile on the final state', () => {
        const s0 = board(
            [[realCard('Envy', 5), realCard('Envy', 4)], [], []],
            [[realCard('Life', 3)], [], []],
        );
        const s: GameState = {
            ...s0, phase: 'compile', useControlMechanic: false,
            player: { ...s0.player, compiled: [false, true, true] },
        };
        let ended: GameState | null = null;
        const after = mods.resolvers.performCompile(s, 0, (_w: Player, final: GameState) => { ended = final; });

        expect(after.winner).toBe('player');
        expect(after.player.lanes[0]).toHaveLength(0);
        expect(ended).not.toBeNull();
        const wb = ended!.winningBoard!;
        expect(wb.laneIndex).toBe(0);
        expect(wb.player.lanes[0].map(c => c.value)).toEqual([5, 4]);
        expect(wb.opponent.lanes[0].map(c => c.protocol)).toEqual(['Life']);
        expect(wb.player.laneValues[0]).toBe(9);
    });
});
