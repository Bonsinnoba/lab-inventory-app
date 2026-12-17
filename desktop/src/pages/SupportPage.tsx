import { useEffect, useRef, useState } from 'react';
import { ArrowRight, BookOpen, Maximize2, Search, X } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import RecordDetailsDialog from '../components/RecordDetailsDialog';
import { supportGuides, supportTopics, type SupportGuide } from '../lib/supportGuides';

const screenshotUrls = import.meta.glob<string>('../assets/support/*.webp', { eager: true, query: '?url', import: 'default' });
const firstGuide = supportGuides[0];

function matchesGuide(guide: SupportGuide, terms: string[]) {
  const search = [guide.title, ...guide.steps, guide.keywords, guide.note].join(' ').toLowerCase();
  return terms.every(term => search.includes(term));
}

export default function SupportPage() {
  const [params] = useSearchParams();
  const active = supportGuides.find(guide => guide.id === params.get('guide')) ?? firstGuide;
  const [search, setSearch] = useState('');
  const [enlarged, setEnlarged] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const article = useRef<HTMLElement>(null);
  const articleHeading = useRef<HTMLHeadingElement>(null);
  const previousGuide = useRef(active.id);
  const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const results = supportTopics.map(topic => ({ ...topic, guides: topic.guides.filter(guide => matchesGuide(guide, terms)) }))
    .filter(topic => topic.guides.length > 0);
  const resultCount = results.reduce((total, topic) => total + topic.guides.length, 0);
  const topic = supportTopics.find(topic => topic.guides.includes(active));
  const screenshot = active.screenshot;
  const image = screenshot && screenshotUrls[`../assets/support/${screenshot.file}.webp`];

  useEffect(() => {
    if (previousGuide.current === active.id) return;
    previousGuide.current = active.id;
    setEnlarged(false);
    article.current?.focus({ preventScroll: true });
    articleHeading.current?.scrollIntoView({ block: 'nearest' });
  }, [active.id]);

  return <div className="support-page mx-auto w-full max-w-[1420px] px-4 py-5 md:px-6">
    <header className="mb-5 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-page-title font-semibold">Support</h1>
        <p className="mt-1 text-sm text-text-secondary">Step-by-step LabOS guides. Screenshots use a demo workspace.</p>
      </div>
      <div className="flex w-full min-w-0 items-center gap-2 rounded-md border border-border bg-surface px-3 focus-within:border-accent sm:max-w-sm">
        <label className="sr-only" htmlFor="support-search">Search support guides</label>
        <Search size={16} aria-hidden="true" className="shrink-0 text-text-secondary"/>
        <input ref={searchInput} id="support-search" type="search" value={search} onChange={event => setSearch(event.target.value)}
          placeholder="Search guides" className="support-search min-w-0 flex-1 border-0 bg-transparent py-2 text-sm focus:outline-none"/>
        {search && <button type="button" aria-label="Clear guide search" onClick={() => { setSearch(''); searchInput.current?.focus(); }}
          className="grid size-7 shrink-0 place-items-center rounded text-text-secondary hover:text-text-primary">
          <X size={15}/>
        </button>}
      </div>
    </header>
    <div className="support-layout">
      <nav aria-label="Support topics" className="support-index rounded-md border border-border bg-surface p-2">
        {terms.length > 0 && <p role="status" className="px-2 pb-2 pt-1 text-xs text-text-secondary">
          {resultCount ? `${resultCount} matching guide${resultCount === 1 ? '' : 's'}` : 'No guides match this search.'}
        </p>}
        {results.map(group => (
          <details key={`${group.title}-${Boolean(terms.length)}`} open={terms.length > 0 || group.title === topic?.title}
            className="rounded-sm border-b border-border last:border-0">
            <summary className="cursor-pointer rounded-sm px-2 py-2 text-sm font-semibold text-text-secondary hover:text-text-primary">{group.title}</summary>
            <ul className="space-y-0.5 px-1 pb-2">
              {group.guides.map(item => <li key={item.id}>
                <Link to={`/support?guide=${item.id}`} aria-current={item.id === active.id ? 'page' : undefined}
                  className={`block rounded-sm px-2.5 py-1.5 text-sm leading-snug ${item.id === active.id
                    ? 'bg-accent/10 font-medium text-accent' : 'text-text-secondary hover:bg-surface-raised hover:text-text-primary'}`}>
                  {item.title}
                </Link>
              </li>)}
            </ul>
          </details>
        ))}
      </nav>
      <article ref={article} tabIndex={-1} aria-labelledby="guide-heading"
        className="min-w-0 rounded-md border border-border bg-surface p-4 focus:outline-none md:p-6">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="mb-1 flex items-center gap-1.5 text-xs text-text-secondary"><BookOpen size={13} aria-hidden="true"/>{topic?.title}</p>
            <h2 ref={articleHeading} id="guide-heading" className="text-xl font-semibold leading-tight">{active.title}</h2>
          </div>
          {active.path && <Link to={active.path} className="ui-button ui-button-sm shrink-0">Open workspace <ArrowRight size={14} aria-hidden="true"/></Link>}
        </div>
        <ol className="support-steps space-y-3 pl-6 text-sm leading-relaxed">
          {active.steps.map(step => <li key={step} className="pl-1">{step}</li>)}
        </ol>
        {active.note && <p className="mt-5 rounded-sm border-l-2 border-accent bg-surface-raised px-3 py-2 text-sm leading-relaxed text-text-secondary">{active.note}</p>}
        {image && screenshot && <figure className="mt-5">
          <button type="button" onClick={() => setEnlarged(true)} aria-label="Enlarge demo screenshot"
            className="relative block w-full overflow-hidden rounded-md border border-border bg-bg focus-visible:outline-accent">
            <img src={image} width={1440} height={900} alt={screenshot.caption} className="block h-auto w-full" loading="lazy"/>
            <span className="absolute bottom-2 right-2 flex items-center gap-1 rounded-sm border border-border bg-surface px-2 py-1 text-xs"><Maximize2 size={13} aria-hidden="true"/> Enlarge</span>
          </button>
          <figcaption className="mt-2 text-xs leading-relaxed text-text-secondary">{screenshot.caption}</figcaption>
          {enlarged && <RecordDetailsDialog title={active.title} kind="Demo screenshot" wide onClose={() => setEnlarged(false)}>
            <img src={image} alt={screenshot.caption} width={1440} height={900} className="block h-auto w-full rounded-sm border border-border"/>
          </RecordDetailsDialog>}
        </figure>}
      </article>
    </div>
  </div>;
}
