/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Fair play for the simulating AI: before it tries moves out on a copy of the game,
 * everything the viewer could not know is replaced by a plausible guess.
 *  - The other side's hand (except revealed cards) and its unknown face-down board
 *    cards are re-dealt at random from everything of theirs the viewer has not seen.
 *  - Both decks are shuffled (nobody knows the order of the next draws); with
 *    shuffleDecks=false the decks stay and only hand and face-down cards are re-dealt
 *    among themselves.
 * Card ids, face state and lane positions stay, so moves found on the copy apply
 * to the real game.
 */

import { Card, GameState, PlayedCard, Player } from '../../../types';
import { shuffleDeck } from '../../../utils/gameLogic';

const toDeckCard = ({ id: _id, isFaceUp: _f, isRevealed: _r, ...card }: PlayedCard): Card => card as Card;

export function hideUnknownInfo(state: GameState, viewer: Player, shuffleDecks = true): GameState {
    const other: Player = viewer === 'opponent' ? 'player' : 'opponent';
    const them = state[other];
    // The AI (opponent side) remembers some face-down values; the human reviewer gets none.
    const known = (card: PlayedCard) => viewer === 'opponent' && state.aiCardMemory?.[card.id] !== undefined;

    const hiddenHand = them.hand.filter(c => !c.isRevealed);
    const hiddenBoard = them.lanes.flat().filter(c => !c.isFaceUp && !c.isRevealed && !known(c));
    const pool = shuffleDeck([...hiddenHand, ...hiddenBoard].map(toDeckCard).concat(them.deckRevealed || !shuffleDecks ? [] : them.deck));

    // Replace a card's identity with the next one from the pool, keeping where and how it lies.
    const redeal = (c: PlayedCard): PlayedCard => ({ ...(pool.shift() as Card), id: c.id, isFaceUp: c.isFaceUp, isRevealed: c.isRevealed });
    const hiddenIds = new Set([...hiddenHand, ...hiddenBoard].map(c => c.id));
    const swap = (c: PlayedCard) => (hiddenIds.has(c.id) ? redeal(c) : c);

    const hand = them.hand.map(swap);
    const lanes = them.lanes.map(lane => lane.map(swap));
    const own = state[viewer];
    return {
        ...state,
        [other]: { ...them, hand, lanes, deck: them.deckRevealed || !shuffleDecks ? them.deck : pool },
        [viewer]: { ...own, deck: own.deckRevealed || !shuffleDecks ? own.deck : shuffleDeck(own.deck) },
    };
}
