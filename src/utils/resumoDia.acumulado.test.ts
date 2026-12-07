/**
 * O acumulado com resumo (`relatoAcumulado`) tem de dar EXATAMENTE o relato do
 * log do ano inteiro — nas duas cópias da regra (tela e e-mail das 18h).
 *
 * Propriedade: para um log gerado e qualquer corte,
 *   relato(log completo) == relato(log depois do corte, base = agregar(log até o corte))
 * e log a mais (janela que começa antes do corte, ou o ano inteiro) não conta duas vezes.
 */
import { describe, it, expect } from 'vitest';
import * as tela from './resumoDia';
import * as email from '../../api/selecoes-do-dia';
import type { EntradaLog, Diario, ResumoAcumulado } from './resumoDia';

const COPIAS = { tela, email } as const;

// ── gerador determinístico ─────────────────────────────────────────────────
function aleatorio(semente: number) {
  let s = semente >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PESSOAS = ['arlana@christus.com.br', ' Jenifer@Christus.com.br ', 'coord@christus.com.br', 'ana@christus.com.br', 'sistema', ''];
const ESCOPOS = ['colegio', 'universidade'];

/** Uma linha de log de qualquer tipo que o relato trata (marco, ajuste, import, cadastro, exportação). */
function linha(r: () => number, ts: string, escopo: string | undefined): EntradaLog {
  const um = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const base = { timestamp: ts, usuario: um(PESSOAS), detalhes: '', ...(escopo ? { escopo } : {}) };
  return um<EntradaLog>([
    { ...base, acao: 'ALTEROU', modulo: 'Seleções', ref: { cargo: 'ASG', sede: 'DT', convocados: 3, compareceram: 1 } },
    { ...base, acao: 'ALTEROU', modulo: 'Seleções', ref: { tipo: um(['edicao', 'lancamento']), cargo: 'ASG' } },
    { ...base, acao: 'CRIOU', modulo: 'Seleções', ref: { cargo: 'Aprendiz', data: '01/01/2026', convocados: 5 } },
    { ...base, acao: 'ALTEROU', modulo: 'Vagas', detalhes: 'Presença confirmada: ASG' },
    { ...base, acao: 'CRIOU', modulo: 'Vagas', ref: { cargo: 'ASG', sede: 'DOM LUÍS', quantidade: Math.floor(r() * 4) } },
    { ...base, acao: 'CRIOU', modulo: 'Vagas', detalhes: 'Seleção agendada: ASG em DT' },
    { ...base, acao: 'CRIOU', modulo: 'Vagas', detalhes: 'Importação da planilha anual: 50 vaga(s).' },
    { ...base, acao: 'CRIOU', modulo: 'Experiências', ref: { colaborador: 'Fulana' } },
    { ...base, acao: 'CRIOU', modulo: 'Experiências', ref: { tipo: 'importacao' } },
    { ...base, acao: 'ALTEROU', modulo: 'Experiências' },
    { ...base, acao: 'CRIOU', modulo: 'Integrações', ref: { colaborador: 'Beltrano' } },
    { ...base, acao: 'CRIOU', modulo: 'Entrevistas', ref: { colaborador: 'Sicrano' } },
    { ...base, acao: 'CRIOU', modulo: 'Treinamentos', ref: { tema: 'NR 35' } },
    { ...base, acao: 'CRIOU', modulo: 'Candidatos', ref: { cargo: 'ASG', data: '02/02/2026', candidato: 'k1' } },
    { ...base, acao: 'CRIOU', modulo: 'Usuários' },
    { ...base, acao: 'EXPORTOU', modulo: 'Vagas', detalhes: 'Baixou o Excel' },
  ]);
}

/** Log de 2026 (e um pouco de dez/2025), com hora perto da meia-noite de Fortaleza de propósito. */
function gerarLog(semente: number, n = 900, comLegado = false): EntradaLog[] {
  const r = aleatorio(semente);
  const inicio = Date.UTC(2025, 11, 28, 3);
  const fim = Date.UTC(2026, 11, 31, 3);
  const log: EntradaLog[] = [];
  for (let i = 0; i < n; i++) {
    let t = inicio + Math.floor(r() * (fim - inicio));
    // 1 em 4 cai entre 02:00 e 04:00 UTC (23h–1h em Fortaleza): a borda do dia.
    if (r() < 0.25) t = t - (t % 86400000) + 2 * 3600000 + Math.floor(r() * 2 * 3600000);
    const escopo = comLegado && r() < 0.1 ? undefined : ESCOPOS[Math.floor(r() * 2)];
    log.push(linha(r, new Date(t).toISOString(), escopo));
  }
  return log;
}

const DIARIOS: Diario[] = [
  { email: 'arlana@christus.com.br', data: '10/03/2026', contagens: { atendimentos: 4 } },
  { email: 'arlana@christus.com.br', data: '15/07/2026', contagens: { atendimentos: 2, testes: 1 } },
  { email: 'coord@christus.com.br', data: '20/11/2026', contagens: { acolhimentos: 3 } },
];

/** DD/MM/AAAA ↔ AAAA-MM-DD */
const iso = (dia: string) => `${dia.slice(6)}-${dia.slice(3, 5)}-${dia.slice(0, 2)}`;
const br = (i: string) => `${i.slice(8)}/${i.slice(5, 7)}/${i.slice(0, 4)}`;
const maisDias = (i: string, n: number) => { const [a, m, d] = i.split('-').map(Number); return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10); };
const fimDoMes = (mes: string) => new Date(Date.UTC(+mes.slice(0, 4), +mes.slice(5, 7), 0)).toISOString().slice(0, 10);
const diaDe = (e: EntradaLog) => iso(tela.diaEmFortaleza(e.timestamp));

/** Os resumos do ano de `corte`, de janeiro ao mês do corte, como o job grava. */
function agregar(copia: typeof tela | typeof email, log: EntradaLog[], corte: string, escopos = ESCOPOS): ResumoAcumulado[] {
  const docs: ResumoAcumulado[] = [];
  for (const escopo of escopos) {
    for (let m = 1; m <= Number(corte.slice(5, 7)); m++) {
      const mes = `${corte.slice(0, 4)}-${String(m).padStart(2, '0')}`;
      const ate = corte < fimDoMes(mes) ? corte : fimDoMes(mes);
      docs.push({ escopo, mes, versaoRegra: copia.VERSAO_REGRA, seladoAte: corte, dias: copia.agregarDias(log, escopo, mes, `${mes}-01`, ate) });
    }
  }
  return docs;
}

for (const [nome, copia] of Object.entries(COPIAS)) {
  describe(`acumulado com resumo — cópia da ${nome}`, () => {
    it('propriedade: log completo == log depois do corte + resumo até o corte (e log a mais não conta duas vezes)', () => {
      let comparados = 0;
      for (let s = 1; s <= 12; s++) {
        const log = gerarLog(s);
        const r = aleatorio(1000 + s);
        for (let k = 0; k < 6; k++) {
          // Corte em qualquer dia de 2026; o dia do relato, depois do corte.
          const corte = maisDias('2026-01-01', Math.floor(r() * 360));
          const dia = maisDias(corte, 1 + Math.floor(r() * 40));
          if (dia.slice(0, 4) !== '2026') continue;
          const D = br(dia);
          const completo = copia.relatoPorPessoa(log, DIARIOS, D, new Map(), [], undefined);
          const base = agregar(copia, log, corte);
          const depois = log.filter(e => diaDe(e) > corte);
          const janela = log.filter(e => diaDe(e) > maisDias(corte, -10));
          expect(copia.relatoPorPessoa(depois, DIARIOS, D, new Map(), [], base)).toEqual(completo);
          expect(copia.relatoPorPessoa(janela, DIARIOS, D, new Map(), [], base)).toEqual(completo);
          expect(copia.relatoPorPessoa(log, DIARIOS, D, new Map(), [], base)).toEqual(completo);
          comparados += completo.length;
        }
      }
      // A propriedade não é vazia: houve gente com relato para comparar.
      expect(comparados).toBeGreaterThan(50);
      // 12 logs × 6 cortes × 4 relatos: com a suíte inteira em paralelo, passa de 5 s.
    }, 30_000);

    it('selo diferente por unidade e por mês (meses antigos selados no fim deles)', () => {
      const log = gerarLog(77);
      const D = '18/11/2026';
      const completo = copia.relatoPorPessoa(log, [], D);
      const selos: Record<string, string> = { colegio: '2026-11-09', universidade: '2026-10-20' };
      const base = ESCOPOS.flatMap(escopo => agregar(copia, log, selos[escopo], [escopo]).map(doc =>
        // Mês fechado selado no último dia dele (o job que parou de regravá-lo).
        doc.mes < selos[escopo].slice(0, 7) ? { ...doc, seladoAte: fimDoMes(doc.mes) } : doc));
      expect(copia.relatoPorPessoa(log.filter(e => diaDe(e) > '2026-10-20'), [], D, new Map(), [], base)).toEqual(completo);
      expect(completo.length).toBeGreaterThan(0);
    });

    it('dia do resumo DEPOIS do selo não soma (o log dele ainda conta)', () => {
      const e: EntradaLog = { timestamp: '2026-12-05T13:00:00.000Z', usuario: 'a@x.com', acao: 'CRIOU', modulo: 'Treinamentos', detalhes: '', escopo: 'colegio' };
      const base: ResumoAcumulado[] = [{ escopo: 'colegio', mes: '2026-12', versaoRegra: copia.VERSAO_REGRA, seladoAte: '2026-12-04',
        dias: { '05': { 'a@x.com': [0, 0, 0, 0, 0, 1] } } }];
      expect(copia.relatoPorPessoa([e], [], '05/12/2026', new Map(), [], base)[0].acumulado.ano).toEqual(['1 treinamento']);
    });

    it('resumo de outra versão da regra é ignorado (conta pelo log)', () => {
      const log = gerarLog(5);
      const D = '10/06/2026';
      const velho = agregar(copia, log, '2026-06-05').map(d => ({ ...d, versaoRegra: copia.VERSAO_REGRA + 1 }));
      expect(copia.relatoPorPessoa(log, [], D, new Map(), [], velho)).toEqual(copia.relatoPorPessoa(log, [], D));
    });

    it('agregarDias: só a unidade pedida, sem `sistema`, chave minúscula, dia sem marco ausente', () => {
      const log: EntradaLog[] = [
        { timestamp: '2026-12-02T02:30:00.000Z', usuario: ' Jenifer@Christus.com.br ', acao: 'CRIOU', modulo: 'Integrações', detalhes: '', escopo: 'colegio' },
        { timestamp: '2026-12-02T13:00:00.000Z', usuario: 'sistema', acao: 'CRIOU', modulo: 'Integrações', detalhes: '', escopo: 'colegio' },
        { timestamp: '2026-12-02T13:00:00.000Z', usuario: 'x@christus.com.br', acao: 'CRIOU', modulo: 'Integrações', detalhes: '', escopo: 'universidade' },
        { timestamp: '2026-12-02T13:00:00.000Z', usuario: 'y@christus.com.br', acao: 'CRIOU', modulo: 'Integrações', detalhes: '' },
        { timestamp: '2026-12-03T13:00:00.000Z', usuario: 'z@christus.com.br', acao: 'ALTEROU', modulo: 'Vagas', detalhes: 'status', escopo: 'colegio' },
      ];
      // 02:30 UTC do dia 2 é 23:30 do dia 1 em Fortaleza.
      expect(copia.agregarDias(log, 'colegio', '2026-12', '2026-12-01', '2026-12-31')).toEqual({
        '01': { 'jenifer@christus.com.br': [0, 0, 0, 1, 0, 0] },
      });
    });

    it('log sem `escopo` (legado) não entra no resumo: antes do selo, some do acumulado', () => {
      // Impacto aceito (07/12/2026): 268 linhas legadas, todas anteriores a 14/10.
      const legado: EntradaLog = { timestamp: '2026-03-10T13:00:00.000Z', usuario: 'a@x.com', acao: 'CRIOU', modulo: 'Treinamentos', detalhes: '' };
      const hoje: EntradaLog = { timestamp: '2026-12-07T13:00:00.000Z', usuario: 'a@x.com', acao: 'CRIOU', modulo: 'Treinamentos', detalhes: '', escopo: 'colegio' };
      const base = agregar(copia, [legado, hoje], '2026-12-06');
      expect(copia.relatoPorPessoa([legado, hoje], [], '07/12/2026')[0].acumulado.ano).toEqual(['2 treinamentos']);
      expect(copia.relatoPorPessoa([hoje], [], '07/12/2026', new Map(), [], base)[0].acumulado.ano).toEqual(['1 treinamento']);
    });

    it('VERSAO_REGRA: a saída de contarMarcos não mudou sem subir a versão', () => {
      const log = gerarLog(2026, 400);
      // Mudou esta saída? A regra de contagem mudou: SUBA VERSAO_REGRA nas duas
      // cópias, atualize a versão e os números abaixo e rode o script
      // reconstruir-acumulado com --gravar depois do deploy — senão a tela
      // soma números da regra velha com os da nova.
      expect({ versao: copia.VERSAO_REGRA, saida: copia.contarMarcos(log) },
        'a contagem mudou: suba VERSAO_REGRA').toEqual({ versao: 1, saida: SAIDA_FIXA });
    });
  });
}

// A saída da regra da versão 1 (07/12/2026) para gerarLog(2026, 400):
// seleções conduzidas, vagas, experiências, integrações, entrevistas, treinamentos.
const SAIDA_FIXA = [52, 35, 24, 25, 27, 16];

describe('as duas cópias concordam no resumo', () => {
  it('agregarDias e o relato com base dão o mesmo nas duas', () => {
    const log = gerarLog(31);
    for (const mes of ['2026-01', '2026-06', '2026-12']) {
      expect(email.agregarDias(log, 'colegio', mes, `${mes}-01`, `${mes}-31`)).toEqual(tela.agregarDias(log, 'colegio', mes, `${mes}-01`, `${mes}-31`));
    }
    const base = agregar(tela, log, '2026-08-15');
    const depois = log.filter(e => diaDe(e) > '2026-08-15');
    expect(email.relatoPorPessoa(depois, DIARIOS, '20/08/2026', new Map(), [], base))
      .toEqual(tela.relatoPorPessoa(depois, DIARIOS, '20/08/2026', new Map(), [], base));
    expect(email.VERSAO_REGRA).toBe(tela.VERSAO_REGRA);
  });
});

describe('logNecessarioDesde (a tela decide de onde ler o log)', () => {
  const doc = (mes: string, seladoAte: string, over: Partial<ResumoAcumulado> = {}): ResumoAcumulado =>
    ({ escopo: 'colegio', mes, versaoRegra: tela.VERSAO_REGRA, seladoAte, dias: {}, ...over });
  const ano = (ate: string, selo: string) => Array.from({ length: Number(ate.slice(5, 7)) }, (_, i) => doc(`2026-${String(i + 1).padStart(2, '0')}`, selo));

  it('tudo selado até ontem: só o log de hoje', () => {
    expect(tela.logNecessarioDesde(ano('2026-12', '2026-12-06'), ['colegio'], '07/12/2026')).toBe('07/12/2026');
  });
  it('selado até sexta, relato de segunda: desde sábado', () => {
    expect(tela.logNecessarioDesde(ano('2026-12', '2026-12-04'), ['colegio'], '07/12/2026')).toBe('05/12/2026');
  });
  it('mês sem resumo (ou de outra versão): desde o dia 1 dele', () => {
    const base = ano('2026-12', '2026-12-06').filter(d => d.mes !== '2026-03');
    expect(tela.logNecessarioDesde(base, ['colegio'], '07/12/2026')).toBe('01/03/2026');
    const velho = ano('2026-12', '2026-12-06').map(d => d.mes === '2026-05' ? { ...d, versaoRegra: 0 } : d);
    expect(tela.logNecessarioDesde(velho, ['colegio'], '07/12/2026')).toBe('01/05/2026');
  });
  it('mês antigo selado no meio dele: do dia seguinte ao selo', () => {
    const base = ano('2026-12', '2026-12-06').map(d => d.mes === '2026-04' ? { ...d, seladoAte: '2026-04-12' } : d);
    expect(tela.logNecessarioDesde(base, ['colegio'], '07/12/2026')).toBe('13/04/2026');
  });
  it('Admin lendo as duas unidades: a unidade sem resumo puxa desde janeiro', () => {
    expect(tela.logNecessarioDesde(ano('2026-12', '2026-12-06'), ['colegio', 'universidade'], '07/12/2026')).toBe('01/01/2026');
  });
  it('relato de um dia passado: nunca depois do próprio dia', () => {
    expect(tela.logNecessarioDesde(ano('2026-12', '2026-12-06'), ['colegio'], '15/09/2026')).toBe('15/09/2026');
  });
  it('de ponta a ponta: log desde logNecessarioDesde + resumo == log do ano', () => {
    const log = gerarLog(9).filter(e => e.escopo === 'colegio');
    for (const [corte, D] of [['2026-12-04', '07/12/2026'], ['2026-07-31', '03/08/2026'], ['2026-02-27', '02/03/2026']]) {
      const base = agregar(tela, log, corte, ['colegio']);
      const desde = iso(tela.logNecessarioDesde(base, ['colegio'], D));
      const parcial = log.filter(e => diaDe(e) >= desde);
      expect(parcial.length).toBeLessThan(log.length);
      expect(tela.relatoPorPessoa(parcial, DIARIOS, D, new Map(), [], base)).toEqual(tela.relatoPorPessoa(log, DIARIOS, D));
    }
  });
});
