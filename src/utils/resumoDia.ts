/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * O relato do dia de cada pessoa — o que ela fez no SGPC, escrito em frases.
 *
 * Nasceu da reunião de 22/09/2026 com a direção: o relatório diário do RH
 * existe para dar VISIBILIDADE ao trabalho do setor, e a primeira versão
 * "não mostrou nada". A segunda repetia o log do sistema linha a linha, e
 * "parece log". Por isso as frases são montadas a partir dos CAMPOS que cada
 * ação grava (`ref`: cargo, sede, números, nome do item), não do texto do log.
 *
 * Decisões da reunião que moram aqui:
 *  - um relato por COLABORADOR por dia;
 *  - sem registro por horário — a ata aponta risco trabalhista (controle de
 *    jornada), e o relato conta O QUE foi feito, não QUANDO;
 *  - acumulado do mês e do ano da própria pessoa.
 *
 * ⚠️ Esta regra existe DUAS vezes: aqui (para a tela) e em
 * `api/selecoes-do-dia.ts` (para o e-mail). A função da Vercel não pode
 * importar de `src/` — ela transpila sem empacotar e o import some no
 * servidor (disparo quebrado de 17/09). O teste `relato concorda com a tela`
 * em `api/` impede as duas cópias de divergirem.
 */

export type Ref = Record<string, string | number | undefined>;

export interface EntradaLog {
  timestamp: string; // ISO, UTC
  usuario: string;   // e-mail de quem fez
  acao: string;      // CRIOU | ALTEROU | EXCLUIU | SINALIZOU
  modulo: string;
  detalhes: string;
  /** Campos da ação. Ausente nos registros anteriores a 22/09/2026. */
  ref?: Ref;
  /** Unidade do registro ('colegio' | 'universidade'). Ausente nos legados (antes de 14/10/2026). */
  escopo?: string;
}

/**
 * Uma tarefa do "Meu dia" — o que o SGPC não registra sozinho.
 *
 * A lista é da EQUIPE, não de cada pessoa: qualquer uma cria uma tarefa nova
 * e ela aparece para todas. Nome igual entre as pessoas é o que faz o
 * acumulado somar — com listas individuais, "Atendimento", "atendimentos" e
 * "Atend." virariam três tarefas. Arquivada some do formulário mas continua
 * dando nome ao que já foi contado nela.
 */
export interface Tarefa {
  id: string;
  nome: string;
  arquivada?: boolean;
  /** Posição no formulário; sem ela, a ordem de criação. */
  ordem?: number;
}

/**
 * As quatro que nasceram da reunião de 22/09/2026 com a direção. Vivem no
 * código para o formulário nunca abrir vazio; um documento com o MESMO id na
 * coleção `tarefasDiario` renomeia ou arquiva a padrão.
 */
export const TAREFAS_PADRAO: Tarefa[] = [
  { id: 'atendimentos', nome: 'Atendimentos a colaboradores', ordem: 1 },
  { id: 'testes', nome: 'Testes psicológicos aplicados', ordem: 2 },
  { id: 'divulgacoes', nome: 'Vagas divulgadas', ordem: 3 },
  { id: 'acolhimentos', nome: 'Novos colaboradores acolhidos', ordem: 4 },
];

/** As padrão mescladas com as da equipe — o documento do banco vence. */
export function listaDeTarefas(daEquipe: Tarefa[]): Tarefa[] {
  const porId = new Map(TAREFAS_PADRAO.map(t => [t.id, t]));
  for (const t of daEquipe) porId.set(t.id, { ...porId.get(t.id), ...t });
  return [...porId.values()].sort((a, b) => (a.ordem ?? 999) - (b.ordem ?? 999) || a.nome.localeCompare(b.nome, 'pt-BR'));
}

/** Quanto já foi contado na tarefa, somando todas as pessoas e dias. */
export function totalContado(id: string, diarios: Pick<Diario, 'contagens'>[]): number {
  return diarios.reduce((t, d) => t + Math.max(0, Math.floor(Number(d.contagens?.[id])) || 0), 0);
}

/** O que a pessoa informou à mão num dia: tarefa → quantidade. */
export interface Diario {
  email: string;
  data: string; // DD/MM/AAAA
  contagens?: Record<string, number>;
}

export interface Secao { titulo: string; frases: string[] }

export interface RelatoPessoa {
  email: string;
  /** Nome do cadastro de usuários; sem ele, o próprio e-mail. */
  nome: string;
  /** Ações registradas no sistema no dia. */
  acoes: number;
  secoes: Secao[];
  /** "No mês" e "No ano": só o que é diferente de zero. */
  acumulado: { mes: string[]; ano: string[] };
}

// ─── datas ──────────────────────────────────────────────────────────────────

// Um formatador só: criar um Intl.DateTimeFormat por chamada custava dezenas de
// µs, e o relato do ano chama isto dezenas de milhares de vezes (reconstrução
// do acumulado, 07/12/2026).
const FORMATO_FORTALEZA = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Fortaleza', day: '2-digit', month: '2-digit', year: 'numeric',
});

/** DD/MM/AAAA de um instante, no fuso de Fortaleza (UTC-3, sem verão). */
export function diaEmFortaleza(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return FORMATO_FORTALEZA.format(d);
}

const mesAno = (dia: string) => dia.slice(3);  // MM/AAAA
const ano = (dia: string) => dia.slice(6);     // AAAA

// ─── português ──────────────────────────────────────────────────────────────

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;

/** "A", "A e B", "A, B e C". */
function enumerar(itens: string[]): string {
  const limpos = itens.map(s => s.trim()).filter(Boolean);
  if (limpos.length <= 1) return limpos[0] || '';
  return `${limpos.slice(0, -1).join(', ')} e ${limpos[limpos.length - 1]}`;
}

/** Nomes demais viram "A, B, C e mais 4" — a frase não pode virar lista. */
function enumerarComTeto(itens: string[], teto = 4): string {
  const unicos = [...new Set(itens.map(s => s.trim()).filter(Boolean))];
  if (unicos.length <= teto) return enumerar(unicos);
  return `${unicos.slice(0, teto).join(', ')} e mais ${unicos.length - teto}`;
}

/** "DIONISIO TORRES" → "Dionisio Torres". Sigla curta (DT, BS) fica como está. */
function titulo(t: unknown): string {
  const s = String(t ?? '').trim();
  if (!s || s.length <= 3) return s;
  return s.toLowerCase().replace(/(^|[\s/(-])(\p{L})/gu, (_, sep, l) => sep + l.toUpperCase())
    .replace(/\b(De|Da|Do|Das|Dos|E)\b/g, m => m.toLowerCase());
}

const txt = (r: Ref | undefined, k: string) => String(r?.[k] ?? '').trim();
const num = (r: Ref | undefined, k: string) => {
  const n = Number(r?.[k]);
  return Number.isFinite(n) ? n : 0;
};

// ─── classificação ─────────────────────────────────────────────────────────

/**
 * A seleção só ganhou módulo próprio no log em 22/09/2026; antes ela ia como
 * "Vagas", e só o começo do texto a distingue de uma alteração de vaga.
 */
function ehSelecao(e: EntradaLog): boolean {
  if (e.modulo === 'Seleções') return true;
  return e.modulo === 'Vagas' && /^(Seleção agendada|Presença confirmada)/.test(e.detalhes || '');
}

/**
 * Configurar usuário, sede ou cargo é manutenção do sistema, não trabalho do RH
 * para a direção ler — fica fora do relato, e não faz ninguém "trabalhar no dia".
 */
const CADASTROS = new Set(['Usuários', 'Sedes', 'Cargos', 'Setores', 'Regiões']);
const ehImportacao = (e: EntradaLog) =>
  e.ref?.tipo === 'importacao' || /^(Import|Importação)/.test(e.detalhes || '');

// ─── as frases ─────────────────────────────────────────────────────────────

/** Lançamentos do módulo Seleções que não são conduzir/agendar no dia. */
const REGISTRO_DE_TELA = new Set(['edicao', 'lancamento']);

function frasesDeSelecao(es: EntradaLog[], dia: string): string[] {
  const frases: string[] = [];
  // Correção feita no módulo Seleções (cargo, setor, números da planilha): não
  // é conduzir a seleção — sem separar, o e-mail diria "Conduziu" a cada ajuste.
  // Idem para a seleção lançada DEPOIS do fato (a planilha no sistema): quem
  // lança hoje a seleção de semana passada não a "conduziu" hoje.
  const edicoes = es.filter(e => e.ref?.tipo === 'edicao').length;
  const lancadas = es.filter(e => e.ref?.tipo === 'lancamento').length;
  const conduzidas = es.filter(e => e.acao === 'ALTEROU' && !REGISTRO_DE_TELA.has(String(e.ref?.tipo)));
  const agendadas = es.filter(e => e.acao === 'CRIOU' && !REGISTRO_DE_TELA.has(String(e.ref?.tipo)));

  for (const e of conduzidas) {
    if (!e.ref) continue;
    const conv = num(e.ref, 'convocados');
    const comp = num(e.ref, 'compareceram');
    const onde = txt(e.ref, 'sede') ? ` em ${titulo(e.ref.sede)}` : '';
    // Zero de comparecimento é dito com todas as letras. Foi a queixa do
    // primeiro relatório ("oito horas esperando três pessoas que não vieram"),
    // e esconder isso não ajuda ninguém a resolver.
    const quantos = comp === 0
      ? `${plural(conv, 'convocado', 'convocados')}, nenhum compareceu`
      : `${plural(conv, 'convocado', 'convocados')}, ${comp} ${comp === 1 ? 'compareceu' : 'compareceram'}`;
    frases.push(`Conduziu a seleção de ${titulo(e.ref.cargo)}${onde}: ${quantos}.`);
  }
  const semRefConduzidas = conduzidas.filter(e => !e.ref).length;
  if (semRefConduzidas) frases.push(`Registrou o comparecimento de ${plural(semRefConduzidas, 'seleção', 'seleções')}.`);

  for (const e of agendadas) {
    if (!e.ref) continue;
    const quando = txt(e.ref, 'data') === dia ? 'para hoje' : `para ${txt(e.ref, 'data')}`;
    const onde = txt(e.ref, 'sede') ? ` em ${titulo(e.ref.sede)}` : '';
    frases.push(`Agendou ${quando} a seleção de ${titulo(e.ref.cargo)}${onde}, com ${plural(num(e.ref, 'convocados'), 'convocado', 'convocados')}.`);
  }
  const semRefAgendadas = agendadas.filter(e => !e.ref).length;
  if (semRefAgendadas) frases.push(`Agendou ${plural(semRefAgendadas, 'seleção', 'seleções')}.`);
  if (lancadas) frases.push(`Lançou ${plural(lancadas, 'seleção já realizada', 'seleções já realizadas')} no sistema.`);
  if (edicoes) frases.push(`Corrigiu os dados de ${plural(edicoes, 'seleção', 'seleções')}.`);
  return frases;
}

/**
 * Candidatos lançados no dia, UMA frase por seleção. Cada candidato salvo é
 * uma linha no log; uma frase por linha viraria lista de chamada no e-mail.
 * ⚠️ Só a contagem: nome de candidato e resultado de teste psicológico nunca
 * vão para o e-mail — o log só guarda cargo, data e o id do candidato.
 */
function frasesDeCandidatos(es: EntradaLog[]): string[] {
  const porSelecao = new Map<string, { cargo: string; data: string; novos: Set<string>; resultados: Set<string> }>();
  let semRef = 0;
  for (const e of es) {
    // Movimento do funil (Kanban): UMA linha para vários candidatos, com
    // `ref.quantos` — antes contava "Atualizou 1 candidato" para 15 (27/10/2026).
    // Entre 1 e 200: o log é gravado pela tela, e um valor forjado (Infinity,
    // negativo) iria para o e-mail da diretoria (revisão de segurança, 27/10/2026).
    if (!e.ref || !txt(e.ref, 'cargo')) { semRef += Math.min(200, Math.max(1, Math.floor(num(e.ref, 'quantos')) || 1)); continue; }
    const k = `${txt(e.ref, 'cargo')}|${txt(e.ref, 'data')}`;
    const g = porSelecao.get(k) || { cargo: txt(e.ref, 'cargo'), data: txt(e.ref, 'data'), novos: new Set<string>(), resultados: new Set<string>() };
    // Por candidato, não por linha: lançar e corrigir o resultado da mesma
    // pessoa duas vezes é um resultado lançado, não dois.
    const quem = txt(e.ref, 'candidato') || String(g.novos.size + g.resultados.size);
    if (e.acao === 'CRIOU') g.novos.add(quem);
    else if (e.acao === 'ALTEROU') g.resultados.add(quem);
    porSelecao.set(k, g);
  }
  const frases: string[] = [];
  for (const g of porSelecao.values()) {
    const naSelecao = `na seleção de ${titulo(g.cargo)}${g.data ? ` de ${g.data}` : ''}`;
    if (g.novos.size) frases.push(`Registrou ${plural(g.novos.size, 'candidato', 'candidatos')} ${naSelecao}.`);
    // Quem acabou de ser registrado e já teve o resultado lançado conta uma vez.
    const soResultado = [...g.resultados].filter(id => !g.novos.has(id)).length;
    if (soResultado) frases.push(`Lançou o resultado de ${plural(soResultado, 'candidato', 'candidatos')} ${naSelecao}.`);
  }
  if (semRef) frases.push(`Atualizou ${plural(semRef, 'candidato', 'candidatos')} em seleções.`);
  return frases;
}

function frasesDeVagas(es: EntradaLog[]): string[] {
  const frases: string[] = [];
  const abertas = es.filter(e => e.acao === 'CRIOU' && !ehImportacao(e));

  // Agrupadas por sede: "Abriu 2 vagas em Dom Luís: Assistente de Tesouraria e ASG."
  const porSede = new Map<string, { cargos: string[]; n: number }>();
  let semRef = 0;
  for (const e of abertas) {
    if (!e.ref) { semRef++; continue; }
    const sede = titulo(e.ref.sede);
    const q = Math.max(1, num(e.ref, 'quantidade'));
    const g = porSede.get(sede) || { cargos: [], n: 0 };
    g.cargos.push(q > 1 ? `${q} de ${titulo(e.ref.cargo)}` : titulo(e.ref.cargo));
    g.n += q;
    porSede.set(sede, g);
  }
  for (const [sede, g] of porSede) {
    frases.push(`Abriu ${plural(g.n, 'vaga', 'vagas')}${sede ? ` em ${sede}` : ''}: ${enumerarComTeto(g.cargos)}.`);
  }
  if (semRef) frases.push(`Abriu ${plural(semRef, 'vaga', 'vagas')}.`);

  const alteradas = es.filter(e => e.acao === 'ALTEROU').length;
  if (alteradas) frases.push(`Atualizou o andamento de ${plural(alteradas, 'vaga', 'vagas')}.`);
  const removidas = es.filter(e => e.acao === 'EXCLUIU').length;
  if (removidas) frases.push(`Removeu ${plural(removidas, 'vaga', 'vagas')}.`);
  return frases;
}

/** Nomes das pessoas citadas nas entradas com ref; o resto só conta. */
function comNomes(es: EntradaLog[], campo: string) {
  return { nomes: es.map(e => txt(e.ref, campo)).filter(Boolean), semNome: es.filter(e => !txt(e.ref, campo)).length };
}

function frasesDePessoas(porModulo: Map<string, EntradaLog[]>): string[] {
  const frases: string[] = [];
  const doModulo = (m: string, acao: string) =>
    (porModulo.get(m) || []).filter(e => e.acao === acao && !ehImportacao(e));

  // Período de experiência (45 e 90 dias).
  const exp = comNomes(doModulo('Experiências', 'CRIOU'), 'colaborador');
  if (exp.nomes.length) frases.push(`Iniciou o acompanhamento do período de experiência de ${enumerarComTeto(exp.nomes)}.`);
  if (exp.semNome) frases.push(`Iniciou ${plural(exp.semNome, 'acompanhamento', 'acompanhamentos')} de período de experiência.`);
  const expAlt = doModulo('Experiências', 'ALTEROU').length;
  if (expAlt) frases.push(`Registrou ${plural(expAlt, 'avaliação', 'avaliações')} de período de experiência.`);

  const integ = comNomes(doModulo('Integrações', 'CRIOU'), 'colaborador');
  if (integ.nomes.length) frases.push(`Registrou a integração de ${enumerarComTeto(integ.nomes)}.`);
  if (integ.semNome) frases.push(`Registrou ${plural(integ.semNome, 'integração', 'integrações')} de novos colaboradores.`);

  const desl = comNomes(doModulo('Entrevistas', 'CRIOU'), 'colaborador');
  if (desl.nomes.length) frases.push(`Realizou a entrevista de desligamento de ${enumerarComTeto(desl.nomes)}.`);
  if (desl.semNome) frases.push(`Realizou ${plural(desl.semNome, 'entrevista', 'entrevistas')} de desligamento.`);

  const trein = doModulo('Treinamentos', 'CRIOU');
  const temas = trein.map(e => txt(e.ref, 'tema')).filter(Boolean);
  if (temas.length) frases.push(`Registrou ${temas.length === 1 ? 'o treinamento' : 'os treinamentos'} ${enumerarComTeto(temas.map(t => `“${t}”`))}.`);
  const treinSem = trein.filter(e => !txt(e.ref, 'tema')).length;
  if (treinSem) frases.push(`Registrou ${plural(treinSem, 'treinamento', 'treinamentos')}.`);

  // ⚠️ Consulta leva nome e especialidade — dado de saúde. Só a contagem vai
  // para o relato, nunca quem nem qual especialidade.
  const cons = doModulo('Consultas', 'CRIOU').length;
  if (cons) frases.push(`Encaminhou ${plural(cons, 'consulta', 'consultas')} de colaboradores.`);

  if ((porModulo.get('Turnover') || []).some(e => e.acao === 'CRIOU')) {
    frases.push('Lançou o balanço mensal de headcount e turnover.');
  }
  return frases;
}

/**
 * Tudo que o relato não escreve por extenso vira uma frase de contagem por
 * módulo, para nada que a pessoa fez sumir do e-mail.
 */
function frasesDeManutencao(porModulo: Map<string, EntradaLog[]>): string[] {
  const frases: string[] = [];
  const ajustes = (m: string) =>
    (porModulo.get(m) || []).filter(e => e.acao !== 'CRIOU' || ehImportacao(e));

  const pessoas = ['Experiências', 'Integrações', 'Entrevistas', 'Treinamentos', 'Consultas', 'Turnover'];
  for (const m of pessoas) {
    // Experiências ALTEROU já virou frase própria ("avaliações de experiência").
    const n = ajustes(m).filter(e => !(m === 'Experiências' && e.acao === 'ALTEROU') && !ehImportacao(e)).length;
    if (n) frases.push(`Atualizou ${plural(n, 'registro', 'registros')} de ${m.toLowerCase()}.`);
  }

  const imports = [...porModulo.values()].flat().filter(ehImportacao).length;
  if (imports) frases.push(`Importou ${plural(imports, 'planilha', 'planilhas')} para o sistema.`);

  const org = (porModulo.get('Organograma') || []).length;
  if (org) frases.push(`Fez ${plural(org, 'ajuste', 'ajustes')} no organograma.`);
  return frases;
}

/**
 * "Atendimentos a colaboradores: 6." — nome da tarefa e a quantidade.
 *
 * Sem plural automático de propósito: a tarefa tem o nome que alguém da equipe
 * digitou, e flexionar texto livre em português erra mais do que acerta.
 */
function frasesDasContagens(contagens: Record<string, number> | undefined, nomeDe: Map<string, string>): string[] {
  const frases: string[] = [];
  for (const [id, n] of Object.entries(contagens || {})) {
    const q = Math.floor(Number(n)) || 0;
    // Contador APAGADO não tem mais nome: a contagem dele deixa de existir
    // para o relato (antes o e-mail mostraria o id interno no lugar do nome).
    if (q <= 0 || !nomeDe.has(id)) continue;
    frases.push(`${nomeDe.get(id)}: ${q}.`);
  }
  return frases;
}

function frasesInformadas(diario: Diario | undefined, atividades: EntradaLog[], nomeDe: Map<string, string>): string[] {
  const frases: string[] = frasesDasContagens(diario?.contagens, nomeDe);
  for (const a of atividades.filter(a => a.acao === 'CRIOU')) {
    const t = txt(a.ref, 'titulo');
    const det = txt(a.ref, 'detalhe');
    // Atividade antiga, sem ref: o texto do log ainda é a melhor descrição.
    frases.push(t ? `${t}${det ? ` — ${det}` : ''}.` : (a.detalhes || '').replace(/^Atividade /, ''));
  }
  return frases;
}

/** O relato de UM dia de UMA pessoa, a partir das entradas dela nesse dia. */
function secoesDoDia(entradas: EntradaLog[], dia: string, diario: Diario | undefined, nomeDe: Map<string, string>): Secao[] {
  const porModulo = new Map<string, EntradaLog[]>();
  for (const e of entradas) {
    const m = ehSelecao(e) ? 'Seleções' : e.modulo;
    if (!porModulo.has(m)) porModulo.set(m, []);
    porModulo.get(m)!.push(e);
  }
  const secoes: Secao[] = [
    { titulo: 'Seleções', frases: [...frasesDeSelecao(porModulo.get('Seleções') || [], dia), ...frasesDeCandidatos(porModulo.get('Candidatos') || [])] },
    { titulo: 'Vagas', frases: frasesDeVagas((porModulo.get('Vagas') || []).filter(e => !ehImportacao(e))) },
    { titulo: 'Pessoas', frases: frasesDePessoas(porModulo) },
    { titulo: 'Também informou', frases: frasesInformadas(diario, porModulo.get('Resumo do Dia') || [], nomeDe) },
    { titulo: 'Manutenção do sistema', frases: frasesDeManutencao(porModulo) },
  ];
  return secoes.filter(s => s.frases.length > 0);
}

// ─── acumulado ─────────────────────────────────────────────────────────────

/**
 * Versão da regra de `contarMarcos`. O resumo gravado (`relatoAcumulado`) leva
 * este número, e resumo de versão diferente é IGNORADO — o job das 18h refaz
 * o mês e o script `reconstruir-acumulado` refaz o ano.
 *
 * ⚠️ Mudou o que conta como marco (filtro, módulo, ordem das 6 posições)? Suba
 * este número nas DUAS cópias e rode `npx tsx scripts/reconstruir-acumulado.mjs
 * --gravar` depois do deploy. Sem isso, o acumulado da tela soma números
 * contados pela regra velha com números contados pela nova. O teste "suba
 * VERSAO_REGRA" falha quando a saída de `contarMarcos` muda.
 */
export const VERSAO_REGRA = 1;

/**
 * Os 6 marcos, nesta ordem: seleções conduzidas, vagas abertas, experiências
 * iniciadas, integrações, entrevistas de desligamento, treinamentos.
 */
export type Marcos = [number, number, number, number, number, number];

/**
 * O acumulado do relato já contado, por unidade e mês — `relatoAcumulado/{escopo}_{AAAA-MM}`.
 * Gravado só pelo job das 18h (conta de serviço); a regra do banco não deixa
 * ninguém escrever pelo app.
 */
export interface ResumoAcumulado {
  escopo: string;
  /** AAAA-MM */
  mes: string;
  versaoRegra: number;
  /** AAAA-MM-DD: o log até este dia (inclusive) já está nos `dias`. */
  seladoAte: string;
  geradoEm?: string;
  /** 'DD' → e-mail (minúsculo) → os 6 marcos. Dia sem marco fica ausente. */
  dias: Record<string, Record<string, number[]>>;
}

const ROTULOS_DOS_MARCOS: [string, string][] = [
  ['seleção conduzida', 'seleções conduzidas'],
  ['vaga aberta', 'vagas abertas'],
  ['experiência iniciada', 'experiências iniciadas'],
  ['integração', 'integrações'],
  ['entrevista de desligamento', 'entrevistas de desligamento'],
  ['treinamento', 'treinamentos'],
];

/** Contagens que valem somar num período — os marcos do trabalho, não os ajustes. */
export function contarMarcos(entradas: EntradaLog[]): Marcos {
  const conta = (f: (e: EntradaLog) => boolean) => entradas.filter(f).length;
  const vagas = entradas
    .filter(e => e.modulo === 'Vagas' && e.acao === 'CRIOU' && !ehImportacao(e) && !ehSelecao(e))
    .reduce((t, e) => t + Math.max(1, num(e.ref, 'quantidade')), 0);
  return [
    conta(e => ehSelecao(e) && e.acao === 'ALTEROU' && !REGISTRO_DE_TELA.has(String(e.ref?.tipo))),
    vagas,
    conta(e => e.modulo === 'Experiências' && e.acao === 'CRIOU' && !ehImportacao(e)),
    conta(e => e.modulo === 'Integrações' && e.acao === 'CRIOU' && !ehImportacao(e)),
    conta(e => e.modulo === 'Entrevistas' && e.acao === 'CRIOU'),
    conta(e => e.modulo === 'Treinamentos' && e.acao === 'CRIOU' && !ehImportacao(e)),
  ];
}

/** As frases do acumulado: os marcos diferentes de zero e as tarefas do "Meu dia". */
export function formatarMarcos(contagem: readonly number[], diarios: Diario[], nomeDe: Map<string, string>): string[] {
  const doSistema = ROTULOS_DOS_MARCOS
    .map(([um, varios], i) => [contagem[i] || 0, um, varios] as [number, string, string])
    .filter(([n]) => n > 0)
    .map(([n, um, varios]) => plural(n, um, varios));

  // As tarefas da equipe somam pelo id, e aparecem como "Nome: total" — o
  // mesmo formato da frase do dia. Ordem: a da lista, não a do banco.
  const somaPorTarefa = new Map<string, number>();
  for (const d of diarios) {
    for (const [id, n] of Object.entries(d.contagens || {})) {
      const q = Math.floor(Number(n)) || 0;
      if (q > 0 && nomeDe.has(id)) somaPorTarefa.set(id, (somaPorTarefa.get(id) || 0) + q);
    }
  }
  const ordemDasTarefas = [...nomeDe.keys()];
  const informadas = [...somaPorTarefa.entries()]
    .sort(([a], [b]) => (ordemDasTarefas.indexOf(a) + 1 || 999) - (ordemDasTarefas.indexOf(b) + 1 || 999))
    .map(([id, total]) => `${nomeDe.get(id) || id}: ${total}`);

  return [...doSistema, ...informadas];
}

/** E-mail como chave: minúsculo e sem espaço. */
const quem = (e: string) => (e || '').trim().toLowerCase();

/**
 * O que entra no relato: `sistema` é o autor de import e manutenção feitos
 * fora da tela (e o que o app grava sem usuário logado) — não é gente, não
 * recebe relato. EXPORTOU (download de planilha) é auditoria, não trabalho do
 * dia. Cadastro é manutenção do sistema.
 */
const entraNoRelato = (e: EntradaLog) =>
  !CADASTROS.has(e.modulo) && quem(e.usuario) !== 'sistema' && e.acao !== 'EXPORTOU';

/** DD/MM/AAAA → AAAA-MM. */
const mesISO = (dia: string) => `${dia.slice(6)}-${dia.slice(3, 5)}`;

/**
 * Os `dias` do resumo de UMA unidade num mês, de `de` a `ate` (AAAA-MM-DD,
 * inclusive): por dia, por pessoa, os 6 marcos. Só o log daquela unidade
 * (`escopo`) — o resumo não pode conter o que o Coordenador dela não lê no log.
 * Log sem `escopo` (legado) não entra em resumo nenhum.
 */
export function agregarDias(
  logs: EntradaLog[], escopo: string, mes: string, de: string, ate: string,
): Record<string, Record<string, number[]>> {
  const grupos = new Map<string, Map<string, EntradaLog[]>>();
  for (const e of logs) {
    if (e.escopo !== escopo || !entraNoRelato(e) || !quem(e.usuario)) continue;
    const dia = diaEmFortaleza(e.timestamp);
    if (!dia || mesISO(dia) !== mes) continue;
    const iso = `${mes}-${dia.slice(0, 2)}`;
    if (iso < de || iso > ate) continue;
    const doDia = grupos.get(dia.slice(0, 2)) || new Map<string, EntradaLog[]>();
    doDia.set(quem(e.usuario), [...(doDia.get(quem(e.usuario)) || []), e]);
    grupos.set(dia.slice(0, 2), doDia);
  }
  const dias: Record<string, Record<string, number[]>> = {};
  for (const dd of [...grupos.keys()].sort()) {
    const pessoas: Record<string, number[]> = {};
    for (const email of [...grupos.get(dd)!.keys()].sort()) {
      const c = contarMarcos(grupos.get(dd)!.get(email)!);
      if (c.some(n => n > 0)) pessoas[email] = c;
    }
    if (Object.keys(pessoas).length) dias[dd] = pessoas;
  }
  return dias;
}

/** Os resumos que valem: versão certa e forma certa. Chave: `{escopo}_{AAAA-MM}`. */
function resumosValidos(base: ResumoAcumulado[] | undefined): Map<string, ResumoAcumulado> {
  const validos = new Map<string, ResumoAcumulado>();
  for (const r of base || []) {
    if (!r || r.versaoRegra !== VERSAO_REGRA || !/^\d{4}-\d{2}$/.test(r.mes) || !/^\d{4}-\d{2}-\d{2}$/.test(r.seladoAte)) continue;
    validos.set(`${r.escopo}_${r.mes}`, r);
  }
  return validos;
}

// ─── entrada ───────────────────────────────────────────────────────────────

/**
 * @param logs      o log até o dia; a função recorta o dia, o mês e o ano por
 *                  conta própria. SEM `base`, tem de ser o log do ANO (o
 *                  acumulado precisa dele). COM `base`, basta o log dos dias
 *                  que os resumos não cobrem (ver `logNecessarioDesde`, na
 *                  cópia da tela) — log a mais não conta duas vezes.
 * @param diarios   o que cada pessoa informou à mão, do ano (lido ao vivo:
 *                  é editável, não entra no resumo)
 * @param dia       DD/MM/AAAA no fuso de Fortaleza
 * @param nomes     e-mail (minúsculo) → nome de exibição
 * @param tarefas   a lista da equipe (sem as padrão: a função as acrescenta).
 *                  Arquivadas entram também — dão nome ao que já foi contado.
 * @param base      os resumos de `relatoAcumulado` do ano. Para cada linha do
 *                  log: se há resumo válido da unidade e do mês dela, e o dia
 *                  dela é ≤ `seladoAte`, ela já está no resumo e o log é
 *                  ignorado; senão conta pelo log. Resumo de outra versão da
 *                  regra é ignorado.
 */
export function relatoPorPessoa(
  logs: EntradaLog[],
  diarios: Diario[],
  dia: string,
  nomes: Map<string, string> = new Map(),
  tarefas: Tarefa[] = [],
  base?: ResumoAcumulado[],
): RelatoPessoa[] {
  logs = logs.filter(entraNoRelato);
  const doAno = logs.filter(e => quem(e.usuario) && ano(diaEmFortaleza(e.timestamp)) === ano(dia));
  const nomeDe = new Map(listaDeTarefas(tarefas).map(t => [t.id, t.nome]));
  const resumos = resumosValidos(base);
  const selo = (r: ResumoAcumulado) => r.seladoAte.replace(/-/g, '');

  // Já contada no resumo: o log dela fica de fora do acumulado (sem contar duas vezes).
  const noResumo = (e: EntradaLog) => {
    const d = diaEmFortaleza(e.timestamp);
    const r = resumos.get(`${e.escopo}_${mesISO(d)}`);
    return !!r && ordem(d) <= selo(r);
  };

  // Quem aparece no dia: mexeu no sistema OU informou algo no "Meu dia".
  const pessoasDoDia = new Set<string>();
  for (const e of logs) if (quem(e.usuario) && diaEmFortaleza(e.timestamp) === dia) pessoasDoDia.add(quem(e.usuario));
  for (const d of diarios) {
    const informou = Object.entries(d.contagens || {}).some(([id, n]) => nomeDe.has(id) && (Math.floor(Number(n)) || 0) > 0);
    if (d.data === dia && informou) pessoasDoDia.add(quem(d.email));
  }

  /** Soma, do resumo, os dias até o selo e até `dia`; `soMes`: só o mês de `dia`. */
  const doResumo = (email: string, soMes: boolean): number[] => {
    const soma = [0, 0, 0, 0, 0, 0];
    for (const r of resumos.values()) {
      if (r.mes.slice(0, 4) !== ano(dia) || (soMes && r.mes !== mesISO(dia))) continue;
      for (const [dd, pessoas] of Object.entries(r.dias || {})) {
        const o = `${r.mes.replace('-', '')}${dd}`;
        const c = pessoas?.[email];
        if (o > selo(r) || o > ordem(dia) || !Array.isArray(c)) continue;
        for (let i = 0; i < 6; i++) soma[i] += Math.max(0, Math.floor(Number(c[i])) || 0);
      }
    }
    return soma;
  };
  const somar = (a: number[], b: number[]) => a.map((n, i) => n + (b[i] || 0));

  const resultado: RelatoPessoa[] = [];
  for (const email of pessoasDoDia) {
    const minhas = doAno.filter(e => quem(e.usuario) === email);
    const noDia = minhas.filter(e => diaEmFortaleza(e.timestamp) === dia);
    const foraDoResumo = resumos.size ? minhas.filter(e => !noResumo(e)) : minhas;
    const noMes = foraDoResumo.filter(e => mesAno(diaEmFortaleza(e.timestamp)) === mesAno(dia) && ordem(diaEmFortaleza(e.timestamp)) <= ordem(dia));
    const noAnoAteHoje = foraDoResumo.filter(e => ordem(diaEmFortaleza(e.timestamp)) <= ordem(dia));
    const meusDiarios = diarios.filter(d => quem(d.email) === email && ano(d.data) === ano(dia) && ordem(d.data) <= ordem(dia));

    resultado.push({
      email,
      nome: (nomes.get(email) || '').trim() || email,
      acoes: noDia.length,
      secoes: secoesDoDia(noDia, dia, meusDiarios.find(d => d.data === dia), nomeDe),
      acumulado: {
        mes: formatarMarcos(somar(contarMarcos(noMes), doResumo(email, true)), meusDiarios.filter(d => mesAno(d.data) === mesAno(dia)), nomeDe),
        ano: formatarMarcos(somar(contarMarcos(noAnoAteHoje), doResumo(email, false)), meusDiarios, nomeDe),
      },
    });
  }

  // Quem mais fez primeiro; empate, ordem alfabética — estável entre dias.
  return resultado.sort((a, b) => b.acoes - a.acoes || a.nome.localeCompare(b.nome, 'pt-BR'));
}

/** DD/MM/AAAA → AAAAMMDD, para comparar datas como texto. */
function ordem(dia: string): string {
  const [d, m, a] = dia.split('/');
  return `${a}${m}${d}`;
}

/**
 * Desde que dia (DD/MM/AAAA) a tela precisa do log para que o relato de `dia`
 * com `base` saia igual ao relato com o log do ano inteiro. Nunca depois de
 * `dia` — as frases do próprio dia vêm do log.
 *
 * Mês sem resumo válido (ausente, de outra versão da regra) conta inteiro como
 * descoberto; mês com resumo fica descoberto do dia seguinte ao `seladoAte`.
 * Só na cópia da tela: o job das 18h lê o ano e não precisa disto.
 *
 * @param escopos as unidades cujo log a tela lê (Coordenador: a dele; Admin: as duas)
 */
export function logNecessarioDesde(base: ResumoAcumulado[], escopos: string[], dia: string): string {
  const resumos = resumosValidos(base);
  const [, mm, aaaa] = dia.split('/');
  for (let m = 1; m <= Number(mm); m++) {
    const mes = `${aaaa}-${String(m).padStart(2, '0')}`;
    let primeiro = '';
    for (const escopo of escopos) {
      const r = resumos.get(`${escopo}_${mes}`);
      // Descoberto a partir do dia 1, ou do dia seguinte ao selo se o selo cai neste mês.
      const desde = !r || r.seladoAte < `${mes}-01` ? 1
        : r.seladoAte.slice(0, 7) === mes ? Number(r.seladoAte.slice(8)) + 1 : 99;
      const ultimoDoMes = new Date(Date.UTC(Number(aaaa), m, 0)).getUTCDate();
      if (desde <= ultimoDoMes) {
        const o = `${mes.replace('-', '')}${String(desde).padStart(2, '0')}`;
        if (!primeiro || o < primeiro) primeiro = o;
      }
    }
    if (primeiro) return primeiro < ordem(dia) ? `${primeiro.slice(6)}/${primeiro.slice(4, 6)}/${primeiro.slice(0, 4)}` : dia;
  }
  return dia;
}
