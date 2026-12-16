/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * "Review my moves" on the results screen (games against Hard / Extra Hard).
 * Turns are reviewed one at a time with a pause in between, so the screen stays responsive.
 */

import React, { useEffect, useState } from 'react';
import { ReviewRating, TurnReview, getRecordedTurns, reviewTurn } from '../logic/ai/hard/moveReview';

const RATING_LABEL: Record<ReviewRating, string> = {
    best: 'Best',
    good: 'Good',
    inaccuracy: 'Inaccuracy',
    mistake: 'Mistake',
};

export function MoveReview() {
    const [turns] = useState(getRecordedTurns);
    const [started, setStarted] = useState(false);
    const [reviews, setReviews] = useState<TurnReview[]>([]);
    const [next, setNext] = useState(0);

    useEffect(() => {
        if (!started || next >= turns.length) return;
        const timer = setTimeout(() => {
            const review = reviewTurn(turns[next], next + 1);
            if (review) setReviews(r => [...r, review]);
            setNext(n => n + 1);
        }, 30);
        return () => clearTimeout(timer);
    }, [started, next, turns]);

    if (turns.length === 0) return null;

    if (!started) {
        return (
            <button className="btn results-log-btn" onClick={() => setStarted(true)}>
                Review my moves
            </button>
        );
    }

    const count = (rating: ReviewRating) => reviews.filter(r => r.rating === rating).length;
    return (
        <section className="move-review final-board-section">
            <h3>Move review</h3>
            <p className="final-board-caption">
                {next < turns.length
                    ? `Reviewing turn ${next + 1} of ${turns.length}...`
                    : `Best ${count('best')}, good ${count('good')}, inaccuracies ${count('inaccuracy')}, mistakes ${count('mistake')}. The review only sees what you could see.`}
            </p>
            <ol className="move-review-list">
                {reviews.map(r => (
                    <li key={r.turnNumber} className={`move-review-item rating-${r.rating}`}>
                        <div className="move-review-head">
                            <span>Turn {r.turnNumber}</span>
                            <span className="move-review-rating">{RATING_LABEL[r.rating]}</span>
                        </div>
                        <div>You: {r.played}</div>
                        {r.rating !== 'best' && <div>Better: {r.best}</div>}
                        {r.reasons.map(reason => (
                            <div key={reason} className="move-review-reason">{reason}</div>
                        ))}
                    </li>
                ))}
            </ol>
        </section>
    );
}
