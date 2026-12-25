import { apiUrl } from '../../../services/apiClient';
import type { ContractDocument, ContractTemplate } from '../types';
import { BUILTIN_CONTRACT_TEMPLATES } from '../defaultTemplates';

const LS_CONTRACTS_KEY = 'ea_contracts_drafts_v1';
const LS_TEMPLATES_KEY = 'ea_contracts_templates_v1';
const LS_DEFAULT_TPL_KEY = 'ea_contracts_default_tpl_v1';

export interface ContractWorkspaceState {
  contracts: ContractDocument[];
  templates: ContractTemplate[];
  defaultTemplateId: string;
}

function mergeTemplates(remote: ContractTemplate[]): ContractTemplate[] {
  const byId = new Map<string, ContractTemplate>();
  for (const tpl of BUILTIN_CONTRACT_TEMPLATES) {
    byId.set(tpl.id, tpl);
  }
  for (const tpl of remote) {
    if (tpl && tpl.id) {
      byId.set(tpl.id, tpl);
    }
  }
  return Array.from(byId.values());
}

export function loadLocalWorkspace(): ContractWorkspaceState {
  let contracts: ContractDocument[] = [];
  let customTemplates: ContractTemplate[] = [];
  let defaultTemplateId = BUILTIN_CONTRACT_TEMPLATES[0].id;

  try {
    const rawC = localStorage.getItem(LS_CONTRACTS_KEY);
    if (rawC) contracts = JSON.parse(rawC);
  } catch { /* ignore */ }

  try {
    const rawT = localStorage.getItem(LS_TEMPLATES_KEY);
    if (rawT) customTemplates = JSON.parse(rawT);
  } catch { /* ignore */ }

  try {
    const rawD = localStorage.getItem(LS_DEFAULT_TPL_KEY);
    if (rawD) defaultTemplateId = rawD;
  } catch { /* ignore */ }

  return {
    contracts: Array.isArray(contracts) ? contracts : [],
    templates: mergeTemplates(Array.isArray(customTemplates) ? customTemplates : []),
    defaultTemplateId,
  };
}

export function saveLocalWorkspace(state: Partial<ContractWorkspaceState>): void {
  try {
    if (state.contracts) {
      localStorage.setItem(LS_CONTRACTS_KEY, JSON.stringify(state.contracts));
    }
    if (state.templates) {
      const customOnly = state.templates.filter((t) => !t.isBuiltIn);
      localStorage.setItem(LS_TEMPLATES_KEY, JSON.stringify(customOnly));
    }
    if (state.defaultTemplateId !== undefined) {
      localStorage.setItem(LS_DEFAULT_TPL_KEY, state.defaultTemplateId);
    }
  } catch { /* ignore */ }
}

export async function fetchContractWorkspace(): Promise<ContractWorkspaceState> {
  const local = loadLocalWorkspace();
  try {
    const res = await fetch(apiUrl('/api/contracts'));
    if (!res.ok) return local;
    const data = await res.json();
    if (data && data.success) {
      const remoteContracts: ContractDocument[] = Array.isArray(data.contracts) ? data.contracts : [];
      const remoteTemplates: ContractTemplate[] = Array.isArray(data.templates) ? data.templates : [];
      const mergedTemplates = mergeTemplates(remoteTemplates);
      const mergedContracts = remoteContracts;
      const defaultId = data.defaultTemplateId || local.defaultTemplateId || BUILTIN_CONTRACT_TEMPLATES[0].id;
      saveLocalWorkspace({
        contracts: mergedContracts,
        templates: mergedTemplates,
        defaultTemplateId: defaultId,
      });
      return {
        contracts: mergedContracts,
        templates: mergedTemplates,
        defaultTemplateId: defaultId,
      };
    }
  } catch {
    // Offline/local fallback
  }
  return local;
}

export async function saveContractDraftRemote(doc: ContractDocument): Promise<void> {
  try {
    await fetch(apiUrl('/api/contracts'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(doc),
    });
  } catch {
    // Local fallback already saved
  }
}

export async function deleteContractDraftRemote(id: string): Promise<void> {
  try {
    await fetch(apiUrl(`/api/contracts/${encodeURIComponent(id)}`), {
      method: 'DELETE',
    });
  } catch {
    // Ignore
  }
}

export async function saveContractTemplateRemote(
  template: ContractTemplate,
  setAsDefault = false
): Promise<void> {
  try {
    await fetch(apiUrl('/api/contracts/templates'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ template, setAsDefault }),
    });
  } catch {
    // Ignore
  }
}

export async function setDefaultTemplateRemote(templateId: string): Promise<void> {
  try {
    await fetch(apiUrl('/api/contracts/templates/default'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ templateId }),
    });
  } catch {
    // Ignore
  }
}

export async function deleteContractTemplateRemote(id: string): Promise<void> {
  try {
    await fetch(apiUrl(`/api/contracts/templates/${encodeURIComponent(id)}`), {
      method: 'DELETE',
    });
  } catch {
    // Ignore
  }
}
