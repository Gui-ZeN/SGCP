/**
 * Registro de uso (lib/uso.ts) com um DOM mínimo — o projeto roda o vitest
 * em node. Casos da auditoria de 18/11/2026.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

type H = Record<string, Function[]>;
const winH: H = {}, docH: H = {};
const add = (h: H) => (t: string, f: Function) => { (h[t] ||= []).push(f); };
const rem = (h: H) => (t: string, f: Function) => { h[t] = (h[t] || []).filter(x => x !== f); };
const fire = (h: H, t: string, ev: any = {}) => (h[t] || []).forEach(f => f(ev));
(globalThis as any).window = { addEventListener: add(winH), removeEventListener: rem(winH), location: { search: '' } };
(globalThis as any).location = { hash: '#/vagas?pessoa=Maria' };
(globalThis as any).document = { hidden: false, body: {}, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, addEventListener: add(docH), removeEventListener: rem(docH) };
let observadores = 0;
(globalThis as any).MutationObserver = class { observe() { observadores++; } disconnect() { observadores--; } };

const gravados: any[] = [];
const modo = { falhar: false, lancar: false };
vi.mock('./firebase', () => ({
  db: {}, isFirebaseEnabled: true, collection: (...a: any[]) => a, serverTimestamp: () => 'ST',
  addDoc: (_c: any, d: any) => {
    // Depois do terminate(db) do Sair, o SDK LANÇA na hora (não rejeita).
    if (modo.lancar) throw new Error('The client has already been terminated.');
    gravados.push(d);
    return modo.falhar ? Promise.reject(new Error('permission-denied')) : Promise.resolve({});
  },
}));
const { iniciarUso } = await import('./uso');
const { registrarAssinatura } = await import('./usoLeituras');
const tipos = (lote: any) => lote.eventos.map((e: any) => e.k);

describe('registro de uso', () => {
  beforeEach(() => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-18T10:00:00-03:00'));
    gravados.length = 0; modo.falhar = false; modo.lancar = false; (document as any).hidden = false;
  });
  afterEach(() => { vi.useRealTimers(); });

  it('um lote por minuto só com atividade; rota sem valores', () => {
    const off = iniciarUso('a@x.com', 'colegio');
    vi.advanceTimersByTime(60_000);
    expect(gravados).toHaveLength(1);
    expect(tipos(gravados[0])).toEqual(['inicio', 'tela']);
    expect(gravados[0].eventos[1].r).toBe('#/vagas?pessoa=…');
    vi.advanceTimersByTime(5 * 60_000);
    expect(gravados).toHaveLength(1); // nada aconteceu: nada gravado
    off();
  });

  it('todo lote abre com a tela atual e o estado da aba (sessão que atravessa a meia-noite)', () => {
    const off = iniciarUso('a@x.com', 'colegio');
    vi.advanceTimersByTime(60_000);
    (document as any).hidden = true; fire(docH, 'visibilitychange'); // grava ao ocultar
    fire(winH, 'error', { message: 'x' });
    vi.advanceTimersByTime(60_000);
    const ultimo = gravados.at(-1);
    expect(tipos(ultimo)).toEqual(['tela', 'oculta', 'erro']);
    expect(ultimo.eventos[0].r).toBe('#/vagas?pessoa=…');
    off();
  });

  it('aba parada no fim de semana: o lote de segunda começa na segunda (cabe nas 24 h da regra)', () => {
    const off = iniciarUso('a@x.com', 'colegio');
    vi.advanceTimersByTime(60_000);              // 1º lote (inicio)
    vi.advanceTimersByTime(62 * 3_600_000);      // nada acontece
    fire(winH, 'error', { message: 'x' });
    vi.advanceTimersByTime(60_000);
    const l = gravados.at(-1);
    expect(l.ate - l.de).toBeLessThanOrEqual(60_000);
    expect(l.eventos[0].t).toBe(l.de);           // o "onde estava" tem a hora de agora
    expect(tipos(l)).toEqual(['tela', 'erro']);
    off();
  });

  it('ocultar a aba e pagehide gravam', () => {
    const off = iniciarUso('a@x.com', 'colegio');
    (document as any).hidden = true; fire(docH, 'visibilitychange');
    expect(gravados).toHaveLength(1);
    (document as any).hidden = false; fire(docH, 'visibilitychange');
    fire(winH, 'pagehide');
    expect(gravados).toHaveLength(2);
    off();
  });

  it('falha de gravação não acumula', async () => {
    const off = iniciarUso('a@x.com', 'colegio');
    modo.falhar = true;
    vi.advanceTimersByTime(60_000);
    await Promise.resolve();
    modo.falhar = false;
    fire(winH, 'error', { message: 'x' });
    vi.advanceTimersByTime(60_000);
    expect(gravados).toHaveLength(2);
    expect(tipos(gravados[1])).toEqual(['tela', 'erro']);
    off();
  });

  it('Sair com o banco já desligado (addDoc lança) não derruba e termina a limpeza', () => {
    const off = iniciarUso('a@x.com', 'colegio');
    fire(winH, 'error', { message: 'x' });
    modo.lancar = true;
    expect(() => off()).not.toThrow();
    expect(winH.error).toHaveLength(0);
    expect(observadores).toBe(0);
  });

  it('ligar de novo sem desligar não duplica ouvintes', () => {
    iniciarUso('a@x.com', 'colegio');
    const off2 = iniciarUso('a@x.com', 'colegio');
    expect(winH.error).toHaveLength(1);
    expect(observadores).toBe(1);
    off2();
    expect(winH.error).toHaveLength(0);
    expect(observadores).toBe(0);
  });

  it('alarme de loop vira evento no lote, com a contagem', () => {
    const off = iniciarUso('a@x.com', 'universidade');
    for (let i = 0; i < 10; i++) registrarAssinatura('candidatos?escopo==universidade');
    vi.advanceTimersByTime(60_000);
    expect(gravados[0].eventos.find((e: any) => e.k === 'alarme')?.r).toBe('candidatos?escopo==universidade');
    expect(gravados[0].leituras[0]).toMatchObject({ q: 'candidatos?escopo==universidade', a: 10 });
    off();
  });

  it('cada consulta leva a ação que a abriu: entrar, trocar de tela; fechar janela e erro não mudam a origem', () => {
    const off = iniciarUso('a@x.com', 'colegio');
    registrarAssinatura('vagas?escopo==colegio');
    (location as any).hash = '#/selecoes?id=123'; fire(winH, 'hashchange');
    registrarAssinatura('candidatos?escopo==colegio&selecaoId==');
    fire(winH, 'error', { message: 'x' });
    registrarAssinatura('selecoes?escopo==colegio');
    vi.advanceTimersByTime(60_000);
    expect(gravados[0].leituras.map((l: any) => [l.q, l.o])).toEqual([
      ['vagas?escopo==colegio', 'inicio'],
      ['candidatos?escopo==colegio&selecaoId==', 'tela #/selecoes?id=…'],
      ['selecoes?escopo==colegio', 'tela #/selecoes?id=…'],
    ]);
    off();
    // Nova entrada no sistema volta a ser "inicio".
    const off2 = iniciarUso('a@x.com', 'colegio');
    registrarAssinatura('vagas?escopo==colegio');
    vi.advanceTimersByTime(60_000);
    expect(gravados.at(-1).leituras[0].o).toBe('inicio');
    off2();
    (location as any).hash = '#/vagas?pessoa=Maria';
  });

  it('popstate (vem ANTES do hashchange) já marca a tela nova; o ouvinte sai no desligar', () => {
    const off = iniciarUso('a@x.com', 'colegio');
    fire(docH, 'click', { target: { closest: () => ({ getAttribute: () => null, innerText: 'Salvar', tagName: 'BUTTON', closest: () => null }) } });
    // Voltar do navegador: popstate → (App renderiza e abre a consulta) → hashchange.
    (location as any).hash = '#/inicio';
    fire(winH, 'popstate');
    registrarAssinatura('vagas?escopo==colegio');
    fire(winH, 'hashchange');
    vi.advanceTimersByTime(60_000);
    expect(gravados[0].leituras.map((l: any) => l.o)).toEqual(['tela #/inicio']);
    off();
    expect(winH.popstate).toHaveLength(0);
    (location as any).hash = '#/vagas?pessoa=Maria';
  });

  it('origem do clique = o mesmo texto limpo do evento (link com dado na rota; botão dentro de linha)', () => {
    const off = iniciarUso('a@x.com', 'colegio');
    const link = { getAttribute: (a: string) => (a === 'href' ? '#/vagas?pessoa=Maria' : null), innerText: 'Maria', tagName: 'A', closest: () => null };
    fire(docH, 'click', { target: { closest: () => link } });
    registrarAssinatura('vagas?escopo==colegio');
    const naLinha = { getAttribute: () => null, innerText: 'Joana', tagName: 'BUTTON', closest: () => ({}) };
    fire(docH, 'click', { target: { closest: () => naLinha } });
    registrarAssinatura('candidatos?escopo==colegio');
    vi.advanceTimersByTime(60_000);
    const cliques = gravados[0].eventos.filter((e: any) => e.k === 'clique').map((e: any) => e.r);
    expect(cliques).toEqual(['#/vagas?pessoa=…', '(item da lista)']);
    expect(gravados[0].leituras.map((l: any) => l.o)).toEqual(cliques.map((r: string) => `clique ${r}`));
    expect(JSON.stringify(gravados[0])).not.toMatch(/Maria|Joana/);
    off();
  });

  it('erro com dado pessoal sai limpo', () => {
    const off = iniciarUso('a@x.com', 'colegio');
    fire(winH, 'unhandledrejection', { reason: { message: 'Falha com Maria Souza (85) 98888-7777 maria@x.com' } });
    vi.advanceTimersByTime(60_000);
    expect(gravados[0].eventos.find((e: any) => e.k === 'erro').r).toBe('Falha com [nome] [número] [e-mail]');
    off();
  });
});
