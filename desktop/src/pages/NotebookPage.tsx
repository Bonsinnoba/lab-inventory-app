import { useLinkedRecord } from '../hooks/useLinkedRecord';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { getNotes, getNote, getAllTags, createNote, updateNote, deleteNote, Note } from '../api/notes';
import { getProjects, Project } from '../api/projects';
import {
  Plus, Search, X, Trash2, Tag as TagIcon, Mic, Volume2, MoreHorizontal, Save, Square, Pause, Play,
  ChevronLeft, ChevronRight,
} from 'lucide-react';
import { useState, useRef, useEffect } from 'react';
import { useToast } from '../contexts/ToastContext';
import NoteRevisionsPanel from '../components/NoteRevisionsPanel';
import VoiceInputModal from '../components/VoiceInputModal';
import {FocusedSpeech} from '../lib/focusedSpeech';
import NoteComposer,{type NoteComposerHandle} from '../components/NoteComposer';
import {noteTextExcerpt} from '../lib/noteFormatting';

type Draft = { id: string | 'new' | null; title: string; body: string; tags: string[]; project_id?: string | null };
const EMPTY_DRAFT: Draft = { id: null, title: '', body: '', tags: [], project_id: null };

export default function NotebookPage() {
  const linked = useLinkedRecord();
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [tagInput, setTagInput] = useState('');
  const [pastePending,setPastePending]=useState(false);
  const [historyTarget,setHistoryTarget]=useState<HTMLDivElement|null>(null);
  const [isListCollapsed, setIsListCollapsed] = useState(false);
  const [showVoice, setShowVoice] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const { data: projects = [] } = useQuery<Project[]>({ queryKey: ['projects-for-notebook'], queryFn: getProjects, staleTime: 30000 });
  const composerRef = useRef<NoteComposerHandle>(null);
  const voiceDraft=useRef<Draft|null>(null);
  const currentDraft=useRef(draft);currentDraft.current=draft;

  // Audio focus state for TTS and microphone
  const speech = useRef<FocusedSpeech|null>(null);
  useEffect(()=>{const controller=new FocusedSpeech((speaking,paused)=>{setIsSpeaking(speaking);setIsPaused(paused);});speech.current=controller;return()=>{controller.dispose();if(speech.current===controller)speech.current=null;};},[]);
  useEffect(()=>{setShowVoice(false);speech.current?.stop();},[draft.id]);

  const { data: notes = [], isLoading, error } = useQuery<Note[]>({
    queryKey: ['notes', { tag: selectedTag, search: searchQuery }],
    queryFn: () => getNotes({ tag: selectedTag || undefined, search: searchQuery || undefined }),
  });

  const linkedNoteQuery = useQuery({
    queryKey: ['note-link', linked.id], queryFn: () => getNote(linked.id!),
    enabled: !!linked.id && !isLoading && !notes.some(note => note.id === linked.id),
  });
  const extraNote = linkedNoteQuery.data?.id === linked.id ? linkedNoteQuery.data : undefined;
  const noteRows = extraNote && !notes.some(note => note.id === extraNote.id) ? [extraNote, ...notes] : notes;
  useEffect(() => { if(linked.id)setIsListCollapsed(false); },[linked.id,linked.key]);

  const { data: allTags = [] } = useQuery<string[]>({
    queryKey: ['tags'],
    queryFn: getAllTags,
  });

  const originalNote = draft.id && draft.id !== 'new' ? noteRows.find((n) => n.id === draft.id) : null;
  const isDirty = draft.id === 'new'
    ? draft.title.trim() !== '' || draft.body.trim() !== ''
    : originalNote
      ? draft.title !== originalNote.title || draft.body !== originalNote.body ||
        JSON.stringify(draft.tags) !== JSON.stringify(originalNote.tags) || draft.project_id !== (originalNote.project_id || null)
      : false;

  const createMutation = useMutation({
    mutationFn: (note: Omit<Note, 'id' | 'created_at' | 'updated_at'>) => createNote(note),
    onSuccess: (created) => {
      queryClient.setQueryData<Note[]>(['notes',{tag:selectedTag,search:searchQuery}],old=>(old||[]).some(n=>n.id===created.id)?(old||[]).map(n=>n.id===created.id?created:n):[created,...(old||[])]);
      queryClient.invalidateQueries({ queryKey: ['project-workspace'] });
      queryClient.invalidateQueries({ queryKey: ['notes'] });
      queryClient.invalidateQueries({ queryKey: ['tags'] });
      queryClient.invalidateQueries({ queryKey: ['experience', 'dashboard'] });
      setDraft({ id: created.id, title: created.title, body: created.body, tags: created.tags, project_id: created.project_id || null });
      showToast('Note created','success',{routine:true});
    },
    onError: (err: any) => showToast(err?.message || 'Failed to create note', 'error'),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, note }: { id: string; note: Partial<Note> }) => updateNote(id, note),
    onSuccess: (updated) => {
      queryClient.setQueryData<Note[]>(['notes',{tag:selectedTag,search:searchQuery}],old=>(old||[]).some(n=>n.id===updated.id)?(old||[]).map(n=>n.id===updated.id?updated:n):[updated,...(old||[])]);
      queryClient.invalidateQueries({ queryKey: ['project-workspace'] });
      queryClient.invalidateQueries({ queryKey: ['notes'] });
      queryClient.invalidateQueries({ queryKey: ['tags'] });
      queryClient.invalidateQueries({ queryKey: ['experience', 'dashboard'] });
      setDraft({ id: updated.id, title: updated.title, body: updated.body, tags: updated.tags, project_id: updated.project_id || null });
      showToast('Note saved','success',{routine:true});
    },
    onError: (err: any) => showToast(err?.message || 'Failed to save note', 'error'),
  });

  const deleteMutation = useMutation({
    mutationFn: deleteNote,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['project-workspace'] });
      queryClient.invalidateQueries({ queryKey: ['notes'] });
      queryClient.invalidateQueries({ queryKey: ['tags'] });
      queryClient.invalidateQueries({ queryKey: ['experience', 'dashboard'] });
      setDraft(EMPTY_DRAFT);
      showToast('Note deleted');
    },
    onError: (err: any) => showToast(err?.message || 'Failed to delete note', 'error'),
  });

  const confirmDiscardIfDirty = () => {
    if(pastePending){showToast('Wait for the image paste to finish before changing notes','error');return false;}
    if (!isDirty) return true;
    return window.confirm('Discard unsaved changes to this note?');
  };

  const handleSelectNote = (note: Note) => {
    if (draft.id === note.id) return;
    if (!confirmDiscardIfDirty()) return;
    setDraft({ id: note.id, title: note.title, body: note.body, tags: note.tags, project_id: note.project_id || null });
  };

  const handleNewNote = () => {
    if (draft.id === 'new' && !isDirty) return;
    if (!confirmDiscardIfDirty()) return;
    setDraft({ id: 'new', title: '', body: '', tags: [], project_id: null });
  };

  const handleSave = () => {
    if(pastePending){showToast('Wait for the image paste to finish before saving','error');return;}
    if (!draft.title.trim()) {
      showToast('Give the note a title before saving', 'error');
      return;
    }
    if (draft.id === 'new') {
      createMutation.mutate({ title: draft.title, body: draft.body, tags: draft.tags, project_id: draft.project_id || undefined });
    } else if (draft.id) {
      updateMutation.mutate({ id: draft.id, note: { title: draft.title, body: draft.body, tags: draft.tags, project_id: draft.project_id || undefined } });
    }
  };

  const handleDelete = () => {
    if(pastePending||createMutation.isPending||updateMutation.isPending){showToast('Wait for the current save to finish before deleting','error');return;}
    if (draft.id && draft.id !== 'new' && window.confirm('Delete this note? This can\'t be undone.')) {
      deleteMutation.mutate(draft.id);
    }
  };

  const handleAddTag = (tag: string) => {
    const trimmed = tag.trim();
    if (trimmed && !draft.tags.includes(trimmed)) {
      setDraft({ ...draft, tags: [...draft.tags, trimmed] });
    }
    setTagInput('');
  };

  // Text-to-speech ("read aloud") -- a plain browser API, no hardware
  // permissions needed, so this works reliably wherever the app runs.
  const handleReadAloud = () => {
    if (isSpeaking) {
      if (isPaused) {
        speech.current?.resume();
        setIsPaused(false);
        return;
      }
      speech.current?.pause();
      setIsPaused(true);
      return;
    }

    let textToRead = '';
    textToRead=composerRef.current?.getSelectedText().trim()||'';
    if (!textToRead) {
      textToRead = `${draft.title ? draft.title + '. ' : ''}${composerRef.current?.getText()||''}`.trim();
    }

    if (!textToRead) {
      showToast('Nothing to read — this note or selection is empty', 'error');
      return;
    }

    speech.current?.speak(textToRead);
  };

  const handleStopReadAloud = () => {speech.current?.stop();};

  const isSaving = createMutation.isPending || updateMutation.isPending;

  return (
    <div className="flex h-full gap-4 p-4 min-h-0">
      {/* List pane */}
      <div className={`flex-shrink-0 bg-surface border border-border rounded-md shadow-md flex flex-col overflow-hidden transition-[width] duration-200 ${isListCollapsed ? 'w-12' : 'w-80'}`}>
        {isListCollapsed ? (
          <div className="flex flex-col items-center pt-4">
            <button
              onClick={() => setIsListCollapsed(false)}
              title="Expand notes list"
              className="p-2 hover:bg-surface-raised rounded-sm transition-colors text-text-secondary hover:text-text-primary"
            >
              <ChevronRight size={17} />
            </button>
          </div>
        ) : (
          <>
        <div className="p-4 border-b border-border flex-shrink-0">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-page-title font-ui font-semibold">Notes</h2>
            <button
              onClick={() => setIsListCollapsed(true)}
              title="Collapse notes list"
              className="p-1.5 hover:bg-surface-raised rounded-sm transition-colors text-text-secondary hover:text-text-primary flex-shrink-0"
            >
              <ChevronLeft size={17} />
            </button>
          </div>
          <div className="relative mb-2">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-text-secondary" size={16} />
            <input
              type="text"
              placeholder="Search notes..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 bg-surface-raised border border-border rounded-sm text-text-primary text-sm placeholder:text-text-secondary focus:outline-none focus:border-accent"
            />
          </div>
          {allTags.length > 0 && (
            <select
              value={selectedTag || ''}
              onChange={(e) => setSelectedTag(e.target.value || null)}
              className="w-full px-3 py-1.5 bg-surface-raised border border-border rounded-sm text-text-primary text-sm mb-2 focus:outline-none focus:border-accent"
            >
              <option value="">All Tags</option>
              {allTags.map((tag) => (
                <option key={tag} value={tag}>{tag}</option>
              ))}
            </select>
          )}
          <button
            onClick={handleNewNote}
            className="w-full flex items-center justify-center gap-2 px-4 py-2 bg-accent text-bg rounded-sm hover:bg-accent-dim transition-colors font-medium"
          >
            <Plus size={16} />
            New Note
          </button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {linked.id && linkedNoteQuery.isError && <p role="status" className="p-4 text-sm text-text-secondary">The linked note is unavailable in this workspace.</p>}
          {isLoading ? (
            <div className="p-4 text-text-secondary text-sm">Loading…</div>
          ) : error && !extraNote ? (
            <div className="p-4 text-status-danger text-sm">Error loading notes</div>
          ) : noteRows.length === 0 ? (
            <div className="p-4 text-text-secondary text-sm text-center">No notes yet</div>
          ) : (
            <div className="divide-y divide-border">
              {noteRows.map((note) => (
                <button
                  key={note.id}
                  {...linked.target(note.id)}
                  onClick={() => handleSelectNote(note)}
                  className={`w-full text-left px-4 py-3 transition-colors ${
                    draft.id === note.id ? 'bg-accent/10 border-l-2 border-l-accent' : 'hover:bg-surface-raised border-l-2 border-l-transparent'
                  }`}
                >
                  <p className="text-sm text-text-primary font-medium truncate">{note.title}</p>
                  <p className="text-xs text-text-secondary truncate mt-0.5">{noteTextExcerpt(note.body) || 'No content'}</p>
                </button>
              ))}
            </div>
          )}
        </div>
          </>
        )}
      </div>

      {/* Editor pane */}
      <div className="flex-1 flex flex-col min-w-0 bg-surface border border-border rounded-md shadow-md overflow-hidden">
        {draft.id === null ? (
          <div className="flex-1 flex items-center justify-center text-text-secondary text-sm">
            Select a note, or create a new one.
          </div>
        ) : (
          <>
            <div className="notebook-note-header flex items-center gap-2 px-3 py-1.5 border-b border-border flex-shrink-0">
              <input
                type="text"
                placeholder="Note title..."
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                className="flex-1 bg-transparent text-text-primary text-base font-semibold placeholder:text-text-secondary focus:outline-none"
              />
              <div className="flex items-center gap-0.5 flex-shrink-0">
                <span role="status" className="mr-2 text-xs text-text-secondary">{isSaving?'Saving…':draft.id==='new'?'Draft':isDirty?'Unsaved changes':'Saved'}</span>
                <button
                  onClick={()=>{voiceDraft.current=draft;setShowVoice(true);}}
                  title="Voice input"
                  className={`p-1.5 rounded-sm transition-colors ${showVoice ? 'bg-accent/20 text-accent' : 'hover:bg-surface-raised text-text-secondary hover:text-text-primary'}`}
                >
                  <Mic size={16} />
                </button>
                <button
                  onClick={handleReadAloud}
                  title={!isSpeaking ? 'Read aloud (reads selected text, or entire note)' : isPaused ? 'Continue reading' : 'Pause reading'}
                  className={`p-1.5 rounded-sm transition-colors ${isSpeaking ? 'bg-accent/20 text-accent' : 'hover:bg-surface-raised text-text-secondary hover:text-text-primary'}`}
                >
                  {!isSpeaking ? <Volume2 size={16} /> : isPaused ? <Play size={16} /> : <Pause size={16} />}
                </button>
                {isSpeaking && (
                  <button
                    onClick={handleStopReadAloud}
                    title="Stop reading"
                    className="p-1.5 rounded-sm hover:bg-surface-raised text-text-secondary hover:text-status-danger transition-colors"
                  >
                    <Square size={16} />
                  </button>
                )}
                <button
                  onClick={handleSave}
                  disabled={isSaving||pastePending}
                  title="Save"
                  className="p-1.5 hover:bg-surface-raised rounded-sm transition-colors text-text-secondary hover:text-status-ok disabled:opacity-50"
                >
                  <Save size={16} />
                </button>
                <div ref={setHistoryTarget} className="flex items-center" aria-label="Note history"/>
                {draft.id !== 'new' && <details key={draft.id} className="note-actions" onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node|null))event.currentTarget.open=false;}} onKeyDown={event=>{if(event.key==='Escape'){event.currentTarget.open=false;event.currentTarget.querySelector('summary')?.focus();}}}>
                  <summary title="Note actions" aria-label="Note actions"><MoreHorizontal size={16}/></summary>
                  <div className="note-actions-menu"><button type="button" disabled={deleteMutation.isPending||pastePending||isSaving} onClick={event=>{event.currentTarget.closest('details')?.removeAttribute('open');handleDelete();}}><Trash2 size={14}/> Delete note…</button></div>
                </details>}
              </div>
            </div>

            <div className="flex-1 min-h-0 flex flex-col">
              <NoteComposer key={draft.id} editorRef={composerRef} value={draft.body} onChange={body=>setDraft(previous=>({...previous,body}))} onSave={handleSave} historyTarget={historyTarget} imagePasteBlocked={isSaving} onPastePendingChange={setPastePending} noteId={draft.id==='new'?undefined:draft.id||undefined} projectId={draft.project_id||undefined}/>
            </div>

            <div className="notebook-note-footer border-t border-border flex-shrink-0">
              <div className="notebook-note-footer-history">
                {draft.id !== 'new' && originalNote && <NoteRevisionsPanel note={originalNote} onRestored={(restored) => setDraft({ id: restored.id, title: restored.title, body: restored.body, tags: restored.tags })} />}
              </div>
              <div className="notebook-note-footer-meta">
                {draft.tags.map((tag) => (
                  <span
                    key={tag}
                    className="px-1.5 py-0.5 bg-surface-raised border border-border rounded-sm text-[11px] text-text-secondary flex items-center gap-1"
                  >
                    <TagIcon size={10} />
                    {tag}
                    <button onClick={() => setDraft({ ...draft, tags: draft.tags.filter((t) => t !== tag) })} className="hover:text-text-primary">
                      <X size={10} />
                    </button>
                  </span>
                ))}
                <select aria-label="Save note to project" value={draft.project_id || ''} onChange={(e) => setDraft({ ...draft, project_id: e.target.value || null })} className="px-2 py-1 bg-surface-raised border border-border rounded-sm text-xs text-text-secondary" title="Save to project">
                  <option value="">No project</option>
                  {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
                </select>
                <input
                  type="text"
                  placeholder="Add tag..."
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleAddTag(tagInput)}
                  className="px-2 py-1 bg-transparent text-text-primary text-xs placeholder:text-text-secondary focus:outline-none w-24"
                />
              </div>
            </div>
          </>
        )}
      </div>

      {showVoice&&<VoiceInputModal onClose={()=>setShowVoice(false)} onInsert={text=>{if(currentDraft.current!==voiceDraft.current)return false;return composerRef.current?.insertText(text)||false;}}/>}

    </div>
  );
}
