import { describe, it, expect, vi } from 'vitest';
import {
  faixaQueFalta, inicioDoDiaEmFortaleza, juntarLogs, abrirLogs, lerPassadoDosLogs, esperaDoPassado, aposOPassado, logsParaRelato,
  MSG_ERRO_PASSADO, type SystemLog,
} from './useLogs';

// O relato do dia não monta com o passado faltando (auditoria 03/12/2026).
describe('logsParaRelato', () => {
  const ls = [{ id: '1' }];
  it('carregando: nada (o bloco não monta o relato)', () => expect(logsParaRelato(ls, true, null)).toBeUndefined());
  it('passado falhou: nada', () => expect(logsParaRelato(ls, false, MSG_ERRO_PASSADO)).toBeUndefined());
  it('as duas partes prontas: os logs', () => expect(logsParaRelato(ls, false, null)).toBe(ls));
});

// carregarAnteriores passa por aposOPassado antes de qualquer coisa.
describe('aposOPassado', () => {
  const pendente = Symbol('pendente');
  const estado = (p: Promise<void>) => Promise.race([p.then(() => 'ok', (e) => e.message), new Promise(r => setTimeout(() => r(pendente), 0))]);

  it('antes do passado chegar: espera (não devolve lista furada)', async () => {
    expect(await estado(aposOPassado(esperaDoPassado()))).toBe(pendente);
  });
  it('passado chegou: segue', async () => {
    const e = esperaDoPassado(); e.chegou();
    expect(await estado(aposOPassado(e))).toBe('ok');
  });
  it('passado falhou: recusa com erro claro', async () => {
    const e = esperaDoPassado(); e.falhou();
    expect(await estado(aposOPassado(e))).toBe(MSG_ERRO_PASSADO);
  });
  it('escuta ainda não aberta: recusa', async () => {
    await expect(aposOPassado(null)).rejects.toThrow(/ainda não começou/);
  });
});

// Escuta só do dia; o resto da janela, uma leitura por sessão (03/12/2026).
describe('inicioDoDiaEmFortaleza', () => {
  it('meia-noite de Fortaleza = 03:00 UTC do mesmo dia local', () => {
    expect(inicioDoDiaEmFortaleza(Date.parse('2026-12-03T13:00:00Z'))).toBe('2026-12-03T03:00:00.000Z');
  });
  it('22h em Fortaleza (01:00 UTC do dia seguinte) ainda é o dia local', () => {
    expect(inicioDoDiaEmFortaleza(Date.parse('2026-12-04T01:00:00Z'))).toBe('2026-12-03T03:00:00.000Z');
  });
  it('00:00 em ponto em Fortaleza já é o dia novo', () => {
    expect(inicioDoDiaEmFortaleza(Date.parse('2026-12-04T03:00:00Z'))).toBe('2026-12-04T03:00:00.000Z');
  });
});

const log = (id: string, timestamp: string): SystemLog =>
  ({ id, timestamp, usuario: 'a@b', acao: 'CRIOU', modulo: 'Vagas', detalhes: '' });

describe('juntarLogs', () => {
  it('não duplica por id e ordena por data desc', () => {
    const hoje = [log('c', '2026-12-03T15:00:00Z'), log('b', '2026-12-03T10:00:00Z')];
    const passado = [log('b', '2026-12-03T10:00:00Z'), log('a', '2026-11-20T10:00:00Z')];
    const anteriores = [log('z', '2026-01-02T10:00:00Z'), log('a', '2026-11-20T10:00:00Z')];
    expect(juntarLogs(hoje, passado, anteriores).map(l => l.id)).toEqual(['c', 'b', 'a', 'z']);
  });
});

describe('abrirLogs + lerPassadoDosLogs', () => {
  const CORTE = '2026-10-19T13:00:00.000Z';
  const HOJE = '2026-12-03T03:00:00.000Z';
  const snap = (...ls: SystemLog[]) => ({ forEach: (f: any) => ls.forEach(({ id, ...d }) => f({ id, data: () => d })) });

  function fakeFs(passado = snap()) {
    const fs = {
      db: {},
      collection: (_db: any, nome: string) => nome,
      where: (campo: string, op: string, valor: any) => [campo, op, valor],
      query: (col: string, ...filtros: any[]) => ({ col, filtros }),
      onSnapshot: vi.fn((_q: any, aoMudar: any) => { fs.emitir = aoMudar; return fs.unsub; }),
      getDocs: vi.fn(async (_q: any) => passado),
      unsub: vi.fn(),
      emitir: (_s: any) => {},
    };
    return fs;
  }
  const cbsHoje = () => ({ aoHoje: vi.fn(), aoErro: vi.fn() });
  const cbsPassado = () => ({ aoPassado: vi.fn(), aoErroPassado: vi.fn() });
  const esvaziar = () => new Promise(r => setTimeout(r, 0));

  it('a escuta do dia NÃO lê o passado (07/12/2026: o Resumo com acumulado não precisa dos 45 dias)', () => {
    const fs = fakeFs();
    abrirLogs(fs, { leitura: 'colegio', inicioHoje: HOJE }, cbsHoje());
    expect(fs.getDocs).not.toHaveBeenCalled();
  });

  it('passado falha duas vezes: erro sinalizado, nunca "pronto com só o dia"', async () => {
    const fs = fakeFs(); const c = cbsPassado();
    fs.getDocs.mockRejectedValue(new Error('unavailable'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    lerPassadoDosLogs(fs, { leitura: 'colegio', corte: CORTE, inicioHoje: HOJE }, c);
    await esvaziar();
    expect(fs.getDocs).toHaveBeenCalledTimes(2); // uma 2ª tentativa
    expect(c.aoErroPassado).toHaveBeenCalledTimes(1);
    expect(c.aoPassado).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('passado falha uma vez e a 2ª tentativa entrega', async () => {
    const fs = fakeFs(); const c = cbsPassado();
    fs.getDocs.mockRejectedValueOnce(new Error('unavailable')).mockResolvedValueOnce(snap(log('p1', '2026-11-01T10:00:00Z')));
    lerPassadoDosLogs(fs, { leitura: 'colegio', corte: CORTE, inicioHoje: HOJE }, c);
    await esvaziar();
    expect(c.aoPassado).toHaveBeenCalledWith([expect.objectContaining({ id: 'p1' })]);
    expect(c.aoErroPassado).not.toHaveBeenCalled();
  });

  it('Coordenador: escuta com escopo == e timestamp >= início de hoje; um único getDocs para [corte, hoje)', async () => {
    const fs = fakeFs();
    abrirLogs(fs, { leitura: 'colegio', inicioHoje: HOJE }, cbsHoje());
    lerPassadoDosLogs(fs, { leitura: 'colegio', corte: CORTE, inicioHoje: HOJE }, cbsPassado());
    expect(fs.onSnapshot).toHaveBeenCalledTimes(1);
    expect(fs.onSnapshot.mock.calls[0][0]).toEqual({ col: 'logs', filtros: [['escopo', '==', 'colegio'], ['timestamp', '>=', HOJE]] });
    expect(fs.getDocs).toHaveBeenCalledTimes(1);
    expect(fs.getDocs.mock.calls[0][0]).toEqual({ col: 'logs', filtros: [['escopo', '==', 'colegio'], ['timestamp', '>=', CORTE], ['timestamp', '<', HOJE]] });
    // mais snapshots da escuta não releem o passado
    fs.emitir(snap()); fs.emitir(snap());
    await Promise.resolve();
    expect(fs.getDocs).toHaveBeenCalledTimes(1);
  });

  it('histórico de vaga (modulo Vagas): o passado filtra o módulo no banco, não só na tela', () => {
    const fs = fakeFs();
    lerPassadoDosLogs(fs, { leitura: 'colegio', corte: CORTE, inicioHoje: HOJE, modulo: 'Vagas' }, cbsPassado());
    expect(fs.getDocs.mock.calls[0][0]).toEqual({ col: 'logs', filtros: [['escopo', '==', 'colegio'], ['modulo', '==', 'Vagas'], ['timestamp', '>=', CORTE], ['timestamp', '<', HOJE]] });
  });

  it('Administrador: escuta e passado pelas duas unidades (índice escopo+timestamp)', () => {
    const fs = fakeFs();
    abrirLogs(fs, { leitura: null, inicioHoje: HOJE }, cbsHoje());
    lerPassadoDosLogs(fs, { leitura: null, corte: CORTE, inicioHoje: HOJE }, cbsPassado());
    expect(fs.onSnapshot.mock.calls[0][0].filtros).toEqual([['escopo', 'in', ['colegio', 'universidade']], ['timestamp', '>=', HOJE]]);
    expect(fs.getDocs).toHaveBeenCalledTimes(1);
    expect(fs.getDocs.mock.calls[0][0].filtros).toEqual([['escopo', 'in', ['colegio', 'universidade']], ['timestamp', '>=', CORTE], ['timestamp', '<', HOJE]]);
  });

  it('entrega cada parte com id; fechar cancela a escuta e ignora o passado que chega depois', async () => {
    const fs = fakeFs(snap(log('p1', '2026-11-01T10:00:00Z'))); const h = cbsHoje(); const p = cbsPassado();
    const fecharHoje = abrirLogs(fs, { leitura: 'colegio', inicioHoje: HOJE }, h);
    const fecharPassado = lerPassadoDosLogs(fs, { leitura: 'colegio', corte: CORTE, inicioHoje: HOJE }, p);
    fs.emitir(snap(log('h1', '2026-12-03T12:00:00Z')));
    expect(h.aoHoje).toHaveBeenCalledWith([expect.objectContaining({ id: 'h1' })]);
    fecharHoje(); fecharPassado();
    expect(fs.unsub).toHaveBeenCalledTimes(1);
    await Promise.resolve(); await Promise.resolve();
    expect(p.aoPassado).not.toHaveBeenCalled();
  });

  it('o passado chega quando a sessão segue aberta', async () => {
    const fs = fakeFs(snap(log('p1', '2026-11-01T10:00:00Z'))); const c = cbsPassado();
    lerPassadoDosLogs(fs, { leitura: 'colegio', corte: CORTE, inicioHoje: HOJE }, c);
    await Promise.resolve(); await Promise.resolve();
    expect(c.aoPassado).toHaveBeenCalledWith([expect.objectContaining({ id: 'p1' })]);
  });
});

// Janela ao vivo de 45 dias; o resto vem a pedido (16/10/2026).
describe('faixaQueFalta', () => {
  const ANO = '2026-01-01';
  const CORTE_OUT = '2026-09-01T12:00:00.000Z'; // 45 dias antes de meados de outubro
  const CORTE_JAN = '2025-12-20T12:00:00.000Z'; // em janeiro a janela começa no ano anterior

  it('o ano: de 1º de janeiro até onde a janela começa', () => {
    expect(faixaQueFalta('recentes', 'ano', CORTE_OUT, ANO)).toEqual({ desde: ANO, ate: CORTE_OUT });
  });

  it('tudo, sem nada antes: tudo o que vem antes da janela', () => {
    expect(faixaQueFalta('recentes', 'tudo', CORTE_OUT, ANO)).toEqual({ desde: '', ate: CORTE_OUT });
  });

  it('tudo depois do ano: só o que vem antes do ano (sem rebuscar o ano)', () => {
    expect(faixaQueFalta('ano', 'tudo', CORTE_OUT, ANO)).toEqual({ desde: '', ate: ANO });
  });

  it('já carregado: nada a buscar', () => {
    expect(faixaQueFalta('ano', 'ano', CORTE_OUT, ANO)).toBeNull();
    expect(faixaQueFalta('tudo', 'ano', CORTE_OUT, ANO)).toBeNull();
    expect(faixaQueFalta('tudo', 'tudo', CORTE_OUT, ANO)).toBeNull();
  });

  it('em janeiro o ano inteiro já está na janela ao vivo', () => {
    expect(faixaQueFalta('recentes', 'ano', CORTE_JAN, ANO)).toBe('nada');
    // e "tudo" depois disso continua buscando antes da janela, não antes do ano
    expect(faixaQueFalta('ano', 'tudo', CORTE_JAN, ANO)).toEqual({ desde: '', ate: CORTE_JAN });
  });
});
