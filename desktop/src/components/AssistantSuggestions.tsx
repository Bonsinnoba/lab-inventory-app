import { useEffect, useState } from 'react';
import { ClipboardCheck, Compass, ListChecks, PenLine, RefreshCw } from 'lucide-react';
import type { AssistantContext } from '../lib/assistantContext';
import { assistantSuggestions, SUGGESTION_INTERVAL_MS } from '../lib/assistantSuggestions';

const icons = { Plan: ListChecks, Write: PenLine, Explore: Compass, Review: ClipboardCheck };

export default function AssistantSuggestions({ context, tools, paused, onChoose }: {
  context: AssistantContext;
  tools: string[];
  paused: boolean;
  onChoose: (prompt: string) => void;
}) {
  const [round, setRound] = useState(() => Math.floor(Date.now() / SUGGESTION_INTERVAL_MS));
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (paused || hovered || focused) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) setRound(value => value + 1);
    }, SUGGESTION_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [paused, hovered, focused]);

  return <section className="assistant-suggestions" aria-label="Suggested prompts"
    onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}
    onFocus={() => setFocused(true)} onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
    }}>
    <div className="assistant-suggestions-heading">
      <h3>Suggested prompts</h3>
      <button type="button" className="assistant-suggestion-refresh" onClick={() => setRound(value => value + 1)}>
        <RefreshCw size={13} aria-hidden="true" /> More ideas
      </button>
    </div>
    <div className="assistant-suggestion-grid">
      {assistantSuggestions(context, tools, round).map(({ topic, title, prompt }) => {
        const Icon = icons[topic];
        return <button key={title} type="button" className="assistant-suggestion" disabled={paused}
          onClick={() => onChoose(prompt)}>
          <Icon className="assistant-suggestion-icon" size={13} aria-hidden="true" />
          <span>{title}</span>
        </button>;
      })}
    </div>
  </section>;
}
