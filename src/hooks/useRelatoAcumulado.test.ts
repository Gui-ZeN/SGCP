import { describe, it, expect } from 'vitest';
import {
  escoposDoLeitor, idsDoAcumulado, resumosDaVersao, inicioDoDiaBR, faixaDoRelato, faixaCoberta,
  caminhoDoRelato, estadoDoRelato, MSG_ERRO_FAIXA, MSG_ERRO_ANO, type Faixa,
} from './useRelatoAcumulado';
import { logNecessarioDesde, VERSAO_REGRA, type ResumoAcumulado } from '../utils/resumoDia';

const resumo = (escopo: string, mes: string, seladoAte: string, versaoRegra = VERSAO_REGRA): ResumoAcumulado =>
  ({ escopo, mes, versaoRegra, seladoAte, dias: {} });

// Hoje = 07/12/2026: a escuta começa à meia-noite de Fortaleza (03:00Z).
const INICIO_HOJE = '2026-12-07T03:00:00.000Z';

describe('quais resumos buscar', () => {
  it('Coordenador: só a própria unidade, de janeiro até o mês do dia', () => {
    expect(idsDoAcumulado(escoposDoLeitor('colegio'), '07/03/2026'))
      .toEqual(['colegio_2026-01', 'colegio_2026-02', 'colegio_2026-03']);
  });
  it('Administrador: as duas unidades', () => {
    const ids = idsDoAcumulado(escoposDoLeitor(null), '15/02/2026');
    expect(ids).toEqual(['colegio_2026-01', 'colegio_2026-02', 'universidade_2026-01', 'universidade_2026-02']);
  });
  it('dezembro: os 12 meses, com o id que a regra aceita (^unidade_AAAA-MM$)', () => {
    const ids = idsDoAcumulado(['universidade'], '07/12/2026');
    expect(ids).toHaveLength(12);
    expect(ids.every(id => /^universidade_2026-(0[1-9]|1[0-2])$/.test(id))).toBe(true);
  });
  it('resumo de outra versão da regra e mês inexistente (null) ficam de fora', () => {
    const ok = resumo('colegio', '2026-01', '2026-01-31');
    expect(resumosDaVersao([ok, null, undefined, resumo('colegio', '2026-02', '2026-02-28', VERSAO_REGRA + 1)])).toEqual([ok]);
  });
});

describe('caminho do relato', () => {
  it('resumos ainda não chegaram: nenhum caminho (carregando)', () => expect(caminhoDoRelato(false, undefined)).toBeNull());
  it('nenhum resumo válido: caminho antigo (log do ano)', () => expect(caminhoDoRelato(false, [])).toBe('fallback'));
  it('com resumo: base', () => expect(caminhoDoRelato(false, [resumo('colegio', '2026-01', '2026-01-31')])).toBe('base'));
  it('erro/permissão ao ler os resumos: caminho antigo, mesmo com resumo na memória', () =>
    expect(caminhoDoRelato(true, [resumo('colegio', '2026-01', '2026-01-31')])).toBe('fallback'));
});

describe('desde e a faixa de log a ler', () => {
  const ateOntem = [
    ...Array.from({ length: 11 }, (_, i) => {
      const mes = `2026-${String(i + 1).padStart(2, '0')}`;
      return resumo('colegio', mes, `${mes}-${new Date(Date.UTC(2026, i + 1, 0)).getUTCDate()}`);
    }),
    resumo('colegio', '2026-12', '2026-12-06'),
  ];

  it('selado até ontem, relato de hoje: nada a ler além da escuta do dia', () => {
    const desde = logNecessarioDesde(ateOntem, ['colegio'], '07/12/2026');
    expect(desde).toBe('07/12/2026');
    expect(faixaDoRelato(desde, '07/12/2026', INICIO_HOJE)).toBeNull();
  });

  it('o job de ontem falhou (selado até 05/12): lê só [06/12, hoje), uma faixa', () => {
    const base = [...ateOntem.slice(0, 11), resumo('colegio', '2026-12', '2026-12-05')];
    const desde = logNecessarioDesde(base, ['colegio'], '07/12/2026');
    expect(desde).toBe('06/12/2026');
    expect(faixaDoRelato(desde, '07/12/2026', INICIO_HOJE)).toEqual({ de: '2026-12-06T03:00:00.000Z', ate: INICIO_HOJE });
  });

  it('dia antigo escolhido na tela (03/12), base selada depois dele: lê só o log daquele dia', () => {
    const desde = logNecessarioDesde(ateOntem, ['colegio'], '03/12/2026');
    expect(desde).toBe('03/12/2026');
    expect(faixaDoRelato(desde, '03/12/2026', INICIO_HOJE)).toEqual({ de: '2026-12-03T03:00:00.000Z', ate: '2026-12-04T03:00:00.000Z' });
  });

  it('Admin: a unidade com o selo mais atrasado decide o desde', () => {
    const base = [...ateOntem, ...ateOntem.slice(0, 11).map(r => ({ ...r, escopo: 'universidade' })), resumo('universidade', '2026-12', '2026-12-02')];
    expect(logNecessarioDesde(base, ['colegio', 'universidade'], '07/12/2026')).toBe('03/12/2026');
  });

  it('mês sem resumo no meio do ano: lê dali em diante', () => {
    const semJunho = ateOntem.filter(r => r.mes !== '2026-06');
    const desde = logNecessarioDesde(semJunho, ['colegio'], '07/12/2026');
    expect(desde).toBe('01/06/2026');
    expect(faixaDoRelato(desde, '07/12/2026', INICIO_HOJE)).toEqual({ de: '2026-06-01T03:00:00.000Z', ate: INICIO_HOJE });
  });

  it('dia futuro: a faixa para no início de hoje (o resto é da escuta)', () => {
    expect(faixaDoRelato('06/12/2026', '10/12/2026', INICIO_HOJE)).toEqual({ de: '2026-12-06T03:00:00.000Z', ate: INICIO_HOJE });
  });

  it('meia-noite de Fortaleza é 03:00Z, e "mais 1" vira o mês', () => {
    expect(inicioDoDiaBR('31/12/2026', 1)).toBe('2027-01-01T03:00:00.000Z');
  });

  it('faixa já lida (inteira dentro de outra) não é lida de novo', () => {
    const lidas = [{ de: '2026-12-01T03:00:00.000Z', ate: INICIO_HOJE }];
    expect(faixaCoberta({ de: '2026-12-03T03:00:00.000Z', ate: '2026-12-04T03:00:00.000Z' }, lidas)).toBe(true);
    expect(faixaCoberta({ de: '2026-11-30T03:00:00.000Z', ate: '2026-12-01T03:00:00.000Z' }, lidas)).toBe(false);
  });
});

describe('quando o relato aparece', () => {
  const base = { carregandoHoje: false, faixa: null, lidas: [] as Faixa[], faixaComErro: null, carregandoLogs: false, erroPassado: null as string | null, ano: null };
  const F = { de: '2026-12-03T03:00:00.000Z', ate: '2026-12-04T03:00:00.000Z' };

  it('base: espera a escuta do dia', () => {
    expect(estadoDoRelato({ ...base, caminho: 'base', carregandoHoje: true })).toEqual({ pronto: false, erro: null });
    expect(estadoDoRelato({ ...base, caminho: 'base' })).toEqual({ pronto: true, erro: null });
  });
  it('base: NÃO espera os 45 dias (carregandoLogs/erroPassado são do passado, que o relato não usa)', () => {
    expect(estadoDoRelato({ ...base, caminho: 'base', carregandoLogs: true, erroPassado: 'x' }).pronto).toBe(true);
  });
  it('dia antigo: só com a faixa dele lida', () => {
    expect(estadoDoRelato({ ...base, caminho: 'base', faixa: F }).pronto).toBe(false);
    expect(estadoDoRelato({ ...base, caminho: 'base', faixa: F, lidas: [F] }).pronto).toBe(true);
  });
  it('faixa falhou: erro, sem relato', () => {
    expect(estadoDoRelato({ ...base, caminho: 'base', faixa: F, faixaComErro: `${F.de}|${F.ate}` }))
      .toEqual({ pronto: false, erro: MSG_ERRO_FAIXA });
  });
  it('sem base: espera o ano E os 45 dias, como antes', () => {
    expect(estadoDoRelato({ ...base, caminho: 'fallback', ano: 'lendo' }).pronto).toBe(false);
    expect(estadoDoRelato({ ...base, caminho: 'fallback', ano: 'ok', carregandoLogs: true }).pronto).toBe(false);
    expect(estadoDoRelato({ ...base, caminho: 'fallback', ano: 'ok' }).pronto).toBe(true);
  });
  it('sem base e o ano falhou: erro (antes o relato saía com o acumulado menor)', () => {
    expect(estadoDoRelato({ ...base, caminho: 'fallback', ano: 'erro' })).toEqual({ pronto: false, erro: MSG_ERRO_ANO });
    expect(estadoDoRelato({ ...base, caminho: 'fallback', ano: 'ok', erroPassado: 'passado' })).toEqual({ pronto: false, erro: 'passado' });
  });
  it('decidindo o caminho: carregando', () => {
    expect(estadoDoRelato({ ...base, caminho: null })).toEqual({ pronto: false, erro: null });
  });
});
