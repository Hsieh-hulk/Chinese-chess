import { PLAYER_PHRASES, type PlayerPhrase } from '@xiangqi/protocol';
import { useState } from 'react';

/** On a narrow screen the menu opens below the fold, so bring it into view. */
const reveal = (menu: HTMLDivElement | null) => menu?.scrollIntoView?.({ block: 'nearest' });

/** Opens the phrases a player can say to the opponent. */
export function PhraseMenu({ onSay }: { onSay: (phrase: PlayerPhrase) => void }) {
  const [isOpen, setIsOpen] = useState(false);
  const say = (phrase: PlayerPhrase) => {
    setIsOpen(false);
    onSay(phrase);
  };
  return (
    <>
      <button type="button" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>說句話</button>
      {isOpen && (
        <div ref={reveal} className="phrases" role="group" aria-label="快捷用語">
          {(Object.keys(PLAYER_PHRASES) as PlayerPhrase[]).map((phrase) => (
            <button key={phrase} type="button" onClick={() => say(phrase)}>{PLAYER_PHRASES[phrase]}</button>
          ))}
        </div>
      )}
    </>
  );
}
