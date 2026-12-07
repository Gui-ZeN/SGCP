/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Reconstrói o acumulado do relato (`relatoAcumulado/{escopo}_{AAAA-MM}`) do
 * ano corrente a partir do log, e confere que ele dá o mesmo relato que o log.
 *
 *   npx tsx scripts/reconstruir-acumulado.mjs            → ENSAIO (não grava)
 *   npx tsx scripts/reconstruir-acumulado.mjs --gravar   → grava
 *
 * (tsx porque a regra vive em api/selecoes-do-dia.ts — o script usa a MESMA
 * função do job das 18h, sem uma terceira cópia.)
 *
 * Quando rodar: na primeira vez (antes de a tela passar a ler o resumo) e
 * sempre que VERSAO_REGRA subir — resumo de versão velha é ignorado pela tela,
 * que então volta a ler o log do ano.
 *
 * O ENSAIO compara, para cada dia útil do ano até ontem, o relato completo
 * (log do ano, sem resumo) com o relato com resumo (resumo selado na véspera +
 * log só do dia), pessoa a pessoa. Tem de dar zero divergências.
 *
 * Só contagens na saída — nenhum nome nem e-mail.
 * Idempotente: grava documentos inteiros, o mesmo conteúdo a cada execução
 * do mesmo dia (só `geradoEm` muda).
 */
import { execSync } from 'node:child_process';
import {
  lerLog, selarMes, gravarResumos, relatoPorPessoa, diaEmFortaleza,
  ESCOPOS_DO_RESUMO, VERSAO_REGRA, somarDias,
} from '../api/selecoes-do-dia.ts';

const GRAVAR = process.argv.includes('--gravar');

let token;
try {
  token = execSync('gcloud auth application-default print-access-token', {
    encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
} catch {
  console.error('Sem credencial do gcloud. Rode: gcloud auth application-default login');
  process.exit(1);
}

const hoje = diaEmFortaleza(new Date().toISOString());           // DD/MM/AAAA, Fortaleza
const iso = d => `${d.slice(6)}-${d.slice(3, 5)}-${d.slice(0, 2)}`;
const br = i => `${i.slice(8)}/${i.slice(5, 7)}/${i.slice(0, 4)}`;
const ontem = somarDias(iso(hoje), -1);
const ano = iso(hoje).slice(0, 4);
if (ontem.slice(0, 4) !== ano) {
  console.log('Hoje é 1º de janeiro: não há dia do ano corrente a selar.');
  process.exit(0);
}

console.log(`${GRAVAR ? 'GRAVANDO' : 'ENSAIO (nada é gravado)'} — ano ${ano}, selado até ${ontem}, regra v${VERSAO_REGRA}, unidades: ${ESCOPOS_DO_RESUMO.join(', ')}`);

const log = await lerLog(hoje, token, 'ano');
console.log(`log do ano lido: ${log.length} documento(s)`);

// ── os documentos ──────────────────────────────────────────────────────────
const geradoEm = new Date().toISOString();
const meses = Array.from({ length: Number(ontem.slice(5, 7)) }, (_, i) => `${ano}-${String(i + 1).padStart(2, '0')}`);
const docs = ESCOPOS_DO_RESUMO.flatMap(escopo =>
  meses.map(mes => selarMes(log, escopo, mes, `${mes}-01`, ontem, undefined, geradoEm)));
for (const d of docs) {
  const pessoasDias = Object.values(d.dias).reduce((t, p) => t + Object.keys(p).length, 0);
  console.log(`  ${d.escopo}_${d.mes}: ${Object.keys(d.dias).length} dia(s), ${pessoasDias} pessoa-dia(s)`);
}

// ── o que fica de fora do resumo (só contagem) ────────────────────────────
const noRelato = e => !['Usuários', 'Sedes', 'Cargos', 'Setores', 'Regiões'].includes(e.modulo)
  && (e.usuario || '').trim().toLowerCase() !== 'sistema' && e.acao !== 'EXPORTOU' && (e.usuario || '').trim();
const fora = {};
for (const e of log.filter(noRelato)) {
  if (ESCOPOS_DO_RESUMO.includes(e.escopo)) continue;
  const k = e.escopo ? `escopo ${e.escopo}` : 'sem escopo (legado)';
  fora[k] = (fora[k] || 0) + 1;
}
console.log('linhas do log que entram no relato mas NÃO no resumo:', Object.keys(fora).length ? fora : 'nenhuma');

// ── a comparação, dia útil a dia útil ─────────────────────────────────────
for (const escopo of ESCOPOS_DO_RESUMO) {
  const doEscopo = log.filter(e => e.escopo === escopo);
  const docsDoEscopo = docs.filter(d => d.escopo === escopo);
  let dias = 0, pessoasDias = 0, divergencias = 0;
  const diasComDivergencia = new Set();
  for (let dia = `${ano}-01-02`; dia <= ontem; dia = somarDias(dia, 1)) {
    const semana = new Date(`${dia}T12:00:00Z`).getUTCDay();
    if (semana === 0 || semana === 6) continue;
    const vespera = somarDias(dia, -1);
    // O resumo como estaria selado na véspera.
    const base = docsDoEscopo
      .filter(d => d.mes <= vespera.slice(0, 7))
      .map(d => ({ ...d, seladoAte: vespera, dias: Object.fromEntries(Object.entries(d.dias).filter(([dd]) => `${d.mes}-${dd}` <= vespera)) }));
    const D = br(dia);
    const completo = relatoPorPessoa(doEscopo, [], D);
    const comBase = relatoPorPessoa(doEscopo.filter(e => iso(diaEmFortaleza(e.timestamp)) === dia), [], D, new Map(), [], base);
    const porEmail = r => new Map(r.map(p => [p.email, JSON.stringify(p)]));
    const a = porEmail(completo), b = porEmail(comBase);
    dias++;
    for (const email of new Set([...a.keys(), ...b.keys()])) {
      pessoasDias++;
      if (a.get(email) !== b.get(email)) { divergencias++; diasComDivergencia.add(dia); }
    }
  }
  console.log(`comparação ${escopo}: ${dias} dia(s) útil(eis), ${pessoasDias} pessoa-dia(s), ${divergencias} divergência(s) em ${diasComDivergencia.size} dia(s)`);
  if (divergencias) process.exitCode = 2;
}

if (!GRAVAR) {
  console.log(`\nENSAIO: ${docs.length} documento(s) seriam gravados. Para gravar: --gravar`);
} else if (process.exitCode === 2) {
  console.error('\nHá divergências: NADA foi gravado.');
} else {
  await gravarResumos(docs, token);
  console.log(`\nGravados ${docs.length} documento(s).`);
}
