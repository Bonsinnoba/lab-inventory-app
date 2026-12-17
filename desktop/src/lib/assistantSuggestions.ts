import type { AssistantContext } from './assistantContext';

type Topic = 'Plan' | 'Write' | 'Explore' | 'Review';
type Suggestion = { topic: Topic; title: string; prompt: string };
type ContextSuggestion = Suggestion & { tools: string[]; project?: boolean };

export const SUGGESTION_INTERVAL_MS = 120_000;

const general: Suggestion[] = [
  { topic: 'Plan', title: 'Plan a troubleshooting session', prompt: 'Help me plan a troubleshooting session. Ask me for the symptoms and what I have already tried.' },
  { topic: 'Write', title: 'Structure a lab note', prompt: 'Give me a concise lab-note template for the objective, observations, results, and next steps.' },
  { topic: 'Explore', title: 'Choose what to measure', prompt: 'Help me decide what to measure for an experiment. Ask about the question I want to answer and the equipment I have.' },
  { topic: 'Review', title: 'Check my calculations', prompt: 'Ask me to paste a calculation, then check the method, units, and assumptions.' },
  { topic: 'Plan', title: 'Create an equipment checklist', prompt: 'Help me build an equipment checkout checklist. Ask what kind of equipment the checklist is for.' },
  { topic: 'Write', title: 'Draft a project handoff', prompt: 'Give me a short project handoff template covering current status, open questions, and next actions.' },
  { topic: 'Explore', title: 'Compare two approaches', prompt: 'Help me compare two experimental approaches. First ask for the options, the goal, and my constraints.' },
  { topic: 'Review', title: 'Spot gaps in a test plan', prompt: 'Ask me for my test plan. Review whether it has clear acceptance criteria, controls, and a way to record unexpected results.' },
  { topic: 'Plan', title: 'Break down a project', prompt: 'Help me turn a project idea into milestones. Ask me what I am building and when I need it.' },
  { topic: 'Write', title: 'Turn observations into a report', prompt: 'Ask me to paste my observations, then help turn them into a short report that separates evidence from interpretation.' },
  { topic: 'Explore', title: 'Work through a concept', prompt: 'Ask what technical concept I am studying. Explain it with a worked example and a short practice question.' },
  { topic: 'Review', title: 'Review a parts list', prompt: 'Ask me to share my parts list and the project constraints, then help me check compatibility and identify missing details.' },
];

const contextual: ContextSuggestion[] = [
  { topic: 'Review', title: 'Summarize the project', prompt: 'Summarize the selected project, its current status, and the next decisions I need to make.', tools: ['get_project', 'get_project_context'], project: true },
  { topic: 'Plan', title: 'Find the next action', prompt: 'Review the selected project and suggest the next practical action. Explain which project details support it.', tools: ['get_project', 'get_project_context'], project: true },
  { topic: 'Review', title: 'Check outstanding tasks', prompt: 'Show open tasks in the selected project, flag overdue work, and separate blockers from routine tasks.', tools: ['get_project_workspace'], project: true },
  { topic: 'Explore', title: 'Review experiment progress', prompt: 'List the selected project’s active experiments and identify which need a follow-up or missing result.', tools: ['get_project_workspace'], project: true },
  { topic: 'Explore', title: 'Find project references', prompt: 'Find notes and resources that help with the selected project’s next milestone. Identify the source for each recommendation.', tools: ['search_project_evidence'], project: true },
  { topic: 'Write', title: 'Draft a project update', prompt: 'Draft a short update for the selected project, covering progress, open issues, and what should happen next.', tools: ['get_project', 'get_project_context'], project: true },
  { topic: 'Review', title: 'Review the project budget', prompt: 'Summarize the selected project’s budget, recorded expenses, and balance. Flag any missing values.', tools: ['get_project_financials'], project: true },
  { topic: 'Plan', title: 'Prepare a project handoff', prompt: 'Draft a handoff for the selected project based on its tasks and experiments. Include what needs a decision or follow-up.', tools: ['get_project_workspace'], project: true },
  { topic: 'Write', title: 'Summarize recent notes', prompt: 'Summarize accessible recent lab notes. Group related findings and point me to the original notes.', tools: ['list_notes'] },
  { topic: 'Explore', title: 'Search lab knowledge', prompt: 'Ask me what topic I want to look up, then find useful records in the lab knowledge base and cite them.', tools: ['search_knowledge'] },
  { topic: 'Explore', title: 'Find parts in inventory', prompt: 'Ask me what part or equipment I need, then look for it in inventory and report availability.', tools: ['search_items'] },
  { topic: 'Explore', title: 'Browse lab storage locations', prompt: 'Show the lab’s storage locations and ask me which one to inspect.', tools: ['list_locations'] },
  { topic: 'Review', title: 'Compare project statuses', prompt: 'List the projects I can access and group them by status. Flag any that need attention based on the available records.', tools: ['list_projects'] },
  { topic: 'Review', title: 'Review spending this month', prompt: 'Show recorded income and expenses for this month. Group expenses by category and flag unusual totals if the data supports it.', tools: ['get_transaction_summary'] },
  { topic: 'Review', title: 'Catch up on lab activity', prompt: 'Summarize recent lab activity I can access. Group related changes and call out any that may need follow-up.', tools: ['list_recent_activity'] },
];

const projectTools = ['get_project', 'get_project_context'];
const workspaceTools = [...projectTools, 'get_project_workspace', 'search_project_evidence', 'list_notes', 'search_knowledge'];
const toolsByScope = {
  none: [], project: projectTools, project_workspace: workspaceTools, project_lab_data: workspaceTools,
  full_project: [...workspaceTools, 'get_project_financials'],
};

function takeRotating<T>(items: T[], count: number, round: number): T[] {
  if (items.length <= count) return items;
  const stride = Math.min(count, items.length - count);
  const start = (round * stride) % items.length;
  return [...items.slice(start), ...items.slice(0, start)].slice(0, count);
}

export function assistantSuggestions(context: AssistantContext, allowedTools: readonly string[], round: number): Suggestion[] {
  const scopedTools = context.scope === 'custom' ? context.customTools : toolsByScope[context.scope];
  const allowed = new Set(allowedTools);
  const candidates = contextual.filter(item => (!item.project || context.projectId) &&
    item.tools.some(tool => allowed.has(tool) && scopedTools.includes(tool)));
  const relevant = takeRotating(candidates, 4, round);
  return [...relevant, ...takeRotating(general, 6 - relevant.length, round)];
}
