import { apiFetch, getApiErrorMessage, normalizeClientError } from './http';
import { invoke } from '@tauri-apps/api/tauri';
import {localFinanceCreate} from '../lib/localFinanceCreate';
import {captureAccountSession, isAccountSessionCurrent} from './auth';
import {getTransactions, type Transaction} from './transactions';
const isTauri=()=>typeof window!=='undefined'&&Boolean((window as any).__TAURI_IPC__);

export interface FundingSource {
  id: string;
  name: string;
  source_type: 'donor' | 'investor' | 'grant_body' | 'institutional' | 'other';
  contact_info?: string;
  notes?: string;
  created_at: string;
  total_contributed?: number;
}

export async function getFundingSources(): Promise<FundingSource[]> {
  if (isTauri()) {
    try {
      const [sources, transactions] = await Promise.all([
        invoke<FundingSource[]>('get_local_funding_sources'),
        getTransactions({ direction: 'income' }),
      ]);
      const contributedCents = new Map<string, number>();
      for (const transaction of transactions) {
        const sourceId = transaction.funding_source_id;
        const cents = Math.round(Number(transaction.amount) * 100);
        if (!sourceId || transaction.direction !== 'income' || !Number.isSafeInteger(cents)) continue;
        contributedCents.set(sourceId, (contributedCents.get(sourceId) || 0) + cents);
      }
      return sources.map(source => ({
        ...source,
        total_contributed: (contributedCents.get(source.id) || 0) / 100,
      }));
    } catch (error) {
      throw new Error('Local finance access failed: ' + String(error));
    }
  }
  const response = await apiFetch('/funding-sources');
  if (!response.ok) throw new Error('Failed to fetch');
  return response.json();
}

export async function getFundingSourceDetails(id: string) {
  const session = captureAccountSession();
  if (!session) throw new Error('Sign in to view funding sources.');
  const local = isTauri();
  let source: FundingSource | undefined;
  let transactions: Transaction[] | null;
  if (local) {
    source = (await getFundingSources()).find(row => row.id === id);
    if (!isAccountSessionCurrent(session)) throw new Error('Account changed while loading funding details.');
    if (!source) throw new Error('This funding source is unavailable on this PC.');
    transactions = await getTransactions().catch(() => null);
  } else {
    const response = await apiFetch(`/funding-sources/${encodeURIComponent(id)}`);
    if (!response.ok) throw new Error('This funding source could not be opened.');
    const result = await response.json() as FundingSource & {transactions?: Transaction[]};
    source = result;
    transactions = Array.isArray(result.transactions) ? result.transactions : null;
  }
  if (!isAccountSessionCurrent(session)) throw new Error('Account changed while loading funding details.');
  if (source.id !== id) throw new Error('The requested funding source is unavailable.');
  const contributions = Array.isArray(transactions) ? transactions
    .filter(row => row.direction === 'income' && row.funding_source_id === id)
    .sort((a,b) => b.date.localeCompare(a.date) || b.created_at.localeCompare(a.created_at)) : null;
  const cents = contributions?.map(row => Math.round(Number(row.amount) * 100));
  const total = cents?.every(Number.isSafeInteger) ? cents.reduce((sum, amount) => sum + amount, 0) / 100 : null;
  return {source, contributions, total, local};
}

export async function createFundingSource(value:any):Promise<FundingSource>{if(isTauri()){return await invoke<FundingSource>('create_local_funding_source',{source:localFinanceCreate(value)}).catch(error=>{throw error instanceof Error?error:new Error(String(error));})} const response=await apiFetch('/funding-sources',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(value)});if(!response.ok)throw new Error('Failed to create');return response.json();}

export async function updateFundingSource(id:string,value:Partial<FundingSource>):Promise<FundingSource>{
  if(isTauri()){
    try { return await invoke<FundingSource>('update_local_funding_source',{id,source:value}); }
    catch(error) { throw normalizeClientError(error, 'Unable to update funding source'); }
  }
  const response=await apiFetch(`/funding-sources/${id}`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(value)});
  if(!response.ok)throw new Error(await getApiErrorMessage(response, 'Unable to update funding source'));
  return response.json();
}

export async function deleteFundingSource(id:string):Promise<void>{if(isTauri()){await invoke('delete_local_funding_source',{id});return} const response=await apiFetch(`/funding-sources/${id}`,{method:'DELETE'});if(!response.ok)throw new Error('Failed to delete');}
