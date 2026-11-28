/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Results screen: the board right before the game-winning compile (that compile wipes the
 * line, so without this you can't see how the game was won). Tap a card to read it.
 */

import React, { useState } from 'react';
import { FinalBoardSide, PlayedCard, Player, WinningBoard } from '../types';
import { protocolColor } from '../utils/protocolColors';
import { CardDetailSheet } from './CardDetailSheet';

interface FinalBoardProps {
    board: WinningBoard;
    winner: Player | null;
    opponentLabel: string;
}

const CardChip: React.FC<{ card: PlayedCard; onOpen: (card: PlayedCard) => void }> = ({ card, onOpen }) => {
    const color = card.color || protocolColor(card.protocol);
    const style = color ? ({ '--chip-color': color } as React.CSSProperties) : undefined;
    return (
        <button
            type="button"
            className={`final-board-chip ${card.isFaceUp ? '' : 'face-down'}`}
            style={style}
            onClick={() => onOpen(card)}
            title={card.isFaceUp ? `${card.protocol}-${card.value}` : `Face-down (${card.protocol}-${card.value})`}
        >
            <span className="final-board-chip-name">{card.protocol}-{card.value}</span>
            {!card.isFaceUp && <span className="final-board-chip-note">face-down · 2</span>}
        </button>
    );
};

const SideRow: React.FC<{ side: FinalBoardSide; owner: Player; winningLane: number; onOpen: (card: PlayedCard) => void }> = ({ side, owner, winningLane, onOpen }) => (
    <div className={`final-board-row ${owner}`}>
        {side.lanes.map((lane, i) => {
            // Uncovered card sits next to the protocol name: the opponent's lane is drawn
            // bottom-up (protocol below the stack), the player's top-down (protocol above)
            const ordered = owner === 'player' ? [...lane].reverse() : lane;
            return (
                <div key={i} className={`final-board-lane ${i === winningLane ? 'winning' : ''}`}>
                    <div className="final-board-protocol">
                        <span>{side.protocols[i]}{side.compiled[i] ? ' ✓' : ''}</span>
                        <span className="final-board-value">{side.laneValues[i]}</span>
                    </div>
                    <div className="final-board-stack">
                        {ordered.length === 0 && <span className="final-board-empty">empty</span>}
                        {ordered.map(card => <CardChip key={card.id} card={card} onOpen={onOpen} />)}
                    </div>
                </div>
            );
        })}
    </div>
);

export const FinalBoard: React.FC<FinalBoardProps> = ({ board, winner, opponentLabel }) => {
    const [openCard, setOpenCard] = useState<PlayedCard | null>(null);
    const winnerSide = winner ? board[winner] : null;
    const compiledProtocol = winnerSide?.protocols[board.laneIndex];

    return (
        <div className="final-board-section">
            <h3>Winning Board</h3>
            <p className="final-board-caption">
                Right before {winner === 'player' ? 'you' : 'the opponent'} compiled {compiledProtocol ?? 'the line'} (highlighted).
                Uncovered cards sit next to the protocol names. Tap a card to read it.
            </p>
            <h4 className="results-label results-opponent-label">{opponentLabel}</h4>
            <SideRow side={board.opponent} owner="opponent" winningLane={board.laneIndex} onOpen={setOpenCard} />
            <SideRow side={board.player} owner="player" winningLane={board.laneIndex} onOpen={setOpenCard} />
            <h4 className="results-label results-player-label">Player</h4>
            {openCard && <CardDetailSheet card={openCard} showContents onClose={() => setOpenCard(null)} withBackdrop />}
        </div>
    );
};
