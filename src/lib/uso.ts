/**
 * Registro de uso do sistema (18/11/2026, pedido do Guilherme): por pessoa e
 * por sessão — telas e o tempo em cada uma, cliques (pelo rótulo), escolhas em
 * listas, janelas, aba em segundo plano, erros e as leituras do banco de cada
 * consulta. Nasceu do loop de 18/11 (1,28 milhão de leituras numa hora, sem
 * dizer de quem nem de qual tela).
 *
 * O que NÃO entra: nada do que se digita, e o texto que vai é limpo de nomes,
 * e-mails e números (utils/usoLimpeza). Grava um lote a cada minuto com
 * atividade e ao esconder a aba; só o Administrador lê (regra de /uso), e o
 * banco apaga sozinho depois de 90 dias (TTL em `expiraEm`).
 */
import { Timestamp } from 'firebase/firestore';
import { db, isFirebaseEnabled, collection, addDoc, serverTimestamp } from './firebase';
import { esvaziarLeituras, ouvirAlarme, marcarOrigem } from './usoLeituras';
import { rotaSemValores, semDadoPessoal, rotuloDoClique, rotuloDaEscolha, tituloDaJanela } from '../utils/usoLimpeza';

export type EventoDeUso =
  | { t: number; k: 'tela'; r: string }
  | { t: number; k: 'clique'; r: string }
  | { t: number; k: 'escolha'; r: string; v: string }
  | { t: number; k: 'janela'; r: string; v: 'abriu' | 'fechou' }
  | { t: number; k: 'oculta' | 'visivel' | 'inicio' }
  | { t: number; k: 'erro'; r: string }
  | { t: number; k: 'alarme'; r: string; v: string };

const LOTE_MS = 60_000;
const MAX_EVENTOS = 300;
const GUARDA_MS = 90 * 864e5;

/** `contexto`: quantos eventos do começo do lote são só o "onde estava" (não contam como atividade). */
let sessao: { email: string; escopo: string | null; id: string; de: number; eventos: EventoDeUso[]; contexto: number } | null = null;
let desligarAtual: (() => void) | null = null;

const versao = () => (document.querySelector('script[type="module"][src*="index-"]')?.getAttribute('src') || 'dev').split('/').pop()!.slice(0, 40);

/**
 * Todo lote abre dizendo em que tela a pessoa está e se a aba está escondida
 * — senão a sessão que atravessa a meia-noite (ou cujo 1º lote falhou) aparecia
 * com 0 min na tela do Admin, que lê um dia por vez (auditoria de 18/11/2026).
 */
const ondeEsta = (t = Date.now()): EventoDeUso[] => [
  { t, k: 'tela', r: rotaSemValores(location.hash) },
  ...(document.hidden ? [{ t, k: 'oculta' as const }] : []),
];

/**
 * A ação que vira a "origem" das consultas abertas a seguir (01/12/2026): o
 * mesmo texto, já limpo, que o evento grava. Fechar janela, ocultar aba e erro
 * não abrem consulta — não mudam a origem.
 */
export function origemDe(e: EventoDeUso): string | null {
  if (e.k === 'tela' || e.k === 'clique' || e.k === 'escolha') return `${e.k} ${e.r}`;
  if (e.k === 'janela' && e.v === 'abriu') return `janela ${e.r}`;
  return null;
}

function anotar(e: EventoDeUso) {
  if (!sessao) return;
  const o = origemDe(e);
  if (o) marcarOrigem(o);
  sessao.eventos.push(e);
  if (sessao.eventos.length >= MAX_EVENTOS) gravarLote();
}

/** Grava o que juntou. Falhou (sem rede, regra antiga): descarta — não acumula nem tenta de novo. */
function gravarLote() {
  if (!sessao || !db || !isFirebaseEnabled) return;
  const leituras = esvaziarLeituras().filter(l => l.a || l.d || l.g);
  // Só o "onde estava" e nenhuma leitura: não houve nada neste minuto. Mas o
  // relógio do lote anda: senão, depois de um fim de semana parado, o 1º lote
  // saía com 60 h (a regra exige ≤ 24 h) e se perdia (auditoria de 18/11/2026).
  if (sessao.eventos.length <= sessao.contexto && !leituras.length) {
    const agora = Date.now();
    sessao.eventos = ondeEsta(agora); sessao.contexto = sessao.eventos.length; sessao.de = agora;
    return;
  }
  const eventos = sessao.eventos, de = sessao.de, ate = Date.now();
  sessao.eventos = ondeEsta(ate); sessao.contexto = sessao.eventos.length; sessao.de = ate;
  // ⚠️ try além do .catch: depois do terminate(db) do Sair o addDoc LANÇA na
  // hora em vez de rejeitar, e o erro saía do cleanup do App derrubando a
  // tela (auditoria de 18/11/2026).
  try {
    addDoc(collection(db, 'uso'), {
      email: sessao.email, sessao: sessao.id, escopo: sessao.escopo, versao: versao(),
      de, ate, eventos, leituras,
      criadoEm: serverTimestamp(), expiraEm: Timestamp.fromMillis(ate + GUARDA_MS),
    }).catch(() => { /* o registro de uso nunca atrapalha quem está usando */ });
  } catch { /* idem */ }
}

/**
 * Rótulo do que foi clicado: só o TEXTO VISÍVEL do botão, limpo. Nunca
 * aria-label/title — é onde a tela põe "Resultado de Fulano", "Não chamar
 * mais Fulano" (revisão de segurança de 18/11/2026). Dentro de uma linha de
 * tabela ou lista o texto é o dado da linha: vira só "(item da lista)".
 */
const LINHA = 'tr, li, [role="row"], [role="listitem"], [data-rotulo]';
function rotuloDe(el: Element): string {
  return rotuloDoClique((el as HTMLElement).innerText || '', !!el.closest(LINHA)) || el.tagName.toLowerCase();
}

/** Liga o registro para quem entrou. Devolve o "desligar" (sair / trocar de conta). */
export function iniciarUso(email: string, escopo: string | null): () => void {
  if (!isFirebaseEnabled || !email) return () => {};
  desligarAtual?.(); // ligado de novo sem desligar: não duplica ouvintes
  const agora0 = Date.now();
  // "inicio" fica fora do contexto: o 1º lote sempre sai (marca a entrada).
  sessao = { email, escopo, id: Math.random().toString(36).slice(2, 12) + agora0.toString(36), de: agora0, eventos: [{ t: agora0, k: 'inicio' }, ...ondeEsta(agora0)], contexto: 0 };
  esvaziarLeituras(); // o que leu antes do login não é desta sessão
  marcarOrigem('inicio'); // o que abre ao entrar é o custo de entrar

  const aoMudarRota = () => anotar({ t: Date.now(), k: 'tela', r: rotaSemValores(location.hash) });
  // ⚠️ A origem da tela nova vem do popstate, que o navegador dispara ANTES do
  // hashchange. No hashchange já era tarde: o ouvinte do App roda primeiro, o
  // React renderiza na hora e o useEffect abre a consulta — que ficava com
  // "clique #/vagas" ou, no Voltar, com a ação anterior ("clique Salvar")
  // (auditoria de 01/12/2026, provado no Chrome com React 19).
  const aoNavegar = () => marcarOrigem(`tela ${rotaSemValores(location.hash)}`);
  const aoClicar = (ev: MouseEvent) => {
    const el = (ev.target as Element | null)?.closest?.('button, a, [role="button"], [role="tab"], summary');
    if (!el) return;
    const href = el.getAttribute('href');
    anotar({ t: Date.now(), k: 'clique', r: href?.startsWith('#/') ? rotaSemValores(href) : rotuloDe(el) });
  };
  const aoEscolher = (ev: Event) => {
    const el = ev.target as HTMLInputElement | HTMLSelectElement;
    // Rótulo visível do campo (o aria-label pode levar nome, como no botão).
    const campo = rotuloDaEscolha(el.closest('label')?.querySelector('.rotulo, span')?.textContent || el.name || el.tagName.toLowerCase(), !!el.closest(LINHA));
    if (el instanceof HTMLSelectElement) anotar({ t: Date.now(), k: 'escolha', r: campo, v: semDadoPessoal(el.selectedOptions[0]?.text || '', 30) });
    else if (el.type === 'checkbox' || el.type === 'radio') anotar({ t: Date.now(), k: 'escolha', r: campo, v: el.checked ? 'marcou' : 'desmarcou' });
    // Texto digitado: nada (decisão de 18/11/2026).
  };
  const aoVisibilidade = () => {
    anotar({ t: Date.now(), k: document.hidden ? 'oculta' : 'visivel' });
    if (document.hidden) gravarLote();
  };
  const aoErro = (ev: ErrorEvent | PromiseRejectionEvent) => {
    const msg = 'message' in ev ? ev.message : String((ev as PromiseRejectionEvent).reason?.message || (ev as PromiseRejectionEvent).reason || '');
    anotar({ t: Date.now(), k: 'erro', r: semDadoPessoal(msg, 150) });
  };
  // Janelas (role=dialog) abrindo e fechando, pelo rótulo DECLARADO (data-uso
  // do Modal) — nunca o título na tela: ele pode ser o nome de alguém.
  const abertas = new Map<Element, string>();
  const tituloDa = (d: Element) => tituloDaJanela(d.getAttribute('data-uso'));
  const observador = new MutationObserver(() => {
    const agora = new Set(document.querySelectorAll('[role="dialog"]'));
    for (const d of agora) if (!abertas.has(d)) { const r = tituloDa(d); abertas.set(d, r); anotar({ t: Date.now(), k: 'janela', r, v: 'abriu' }); }
    for (const [d, r] of abertas) if (!agora.has(d)) { abertas.delete(d); anotar({ t: Date.now(), k: 'janela', r, v: 'fechou' }); }
  });

  window.addEventListener('popstate', aoNavegar);
  window.addEventListener('hashchange', aoMudarRota);
  document.addEventListener('click', aoClicar, true);
  document.addEventListener('change', aoEscolher, true);
  document.addEventListener('visibilitychange', aoVisibilidade);
  window.addEventListener('pagehide', gravarLote);
  window.addEventListener('error', aoErro);
  window.addEventListener('unhandledrejection', aoErro);
  observador.observe(document.body, { childList: true, subtree: true });
  ouvirAlarme((q, n) => anotar({ t: Date.now(), k: 'alarme', r: q.slice(0, 120), v: `${n} assinaturas em 1 min` }));
  const relogio = setInterval(gravarLote, LOTE_MS);

  const desligar = () => {
    if (desligarAtual !== desligar) return; // já desligado (ou substituído)
    desligarAtual = null;
    gravarLote();
    clearInterval(relogio);
    ouvirAlarme(null);
    observador.disconnect();
    window.removeEventListener('popstate', aoNavegar);
    window.removeEventListener('hashchange', aoMudarRota);
    document.removeEventListener('click', aoClicar, true);
    document.removeEventListener('change', aoEscolher, true);
    document.removeEventListener('visibilitychange', aoVisibilidade);
    window.removeEventListener('pagehide', gravarLote);
    window.removeEventListener('error', aoErro);
    window.removeEventListener('unhandledrejection', aoErro);
    sessao = null;
  };
  desligarAtual = desligar;
  return desligar;
}
