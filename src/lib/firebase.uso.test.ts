/**
 * O embrulho de onSnapshot/getDocs em lib/firebase.ts (registro de uso): conta
 * sem mudar nada para o app, e conta pela escuta-espiã — a do app, com o cache
 * persistente, nunca vê a resposta do servidor (auditoria de 18/11/2026).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const chamadas: any[][] = [];
const cancelados: string[] = [];
vi.mock('firebase/firestore', async (orig) => {
  const real: any = await orig();
  return {
    ...real,
    initializeFirestore: () => ({ fake: true }),
    getFirestore: () => ({ fake: true }),
    getDocFromServer: async () => ({}),
    persistentLocalCache: () => ({}), persistentMultipleTabManager: () => ({}),
    onSnapshot: (...a: any[]) => { const n = chamadas.push(a); return () => { cancelados.push(String(n)); }; },
    getDocs: async (q: any) => { if (q === 'ERRO') throw new Error('boom'); return { size: 3, metadata: { fromCache: false }, marca: 'snap' }; },
  };
});
vi.mock('firebase/auth', () => ({ getAuth: () => ({}), GoogleAuthProvider: class {}, signInWithPopup: () => {}, signOut: () => {} }));
vi.mock('firebase/app', () => ({ initializeApp: () => ({}), getApp: () => ({}), getApps: () => [] }));

const fb: any = await import('./firebase');
const L = await import('./usoLeituras');
const vagas = { type: 'query', _query: { path: { segments: ['vagas'] } } };

describe('embrulho de leitura (registro de uso)', () => {
  beforeEach(() => { chamadas.length = 0; cancelados.length = 0; L.esvaziarLeituras(); });

  it('a escuta do app recebe EXATAMENTE os argumentos dela; cancelar cancela as duas', () => {
    const ok = vi.fn(), err = vi.fn();
    const u = fb.onSnapshot(vagas, ok, err);
    const app = chamadas.find(c => c[1] === ok)!;
    expect(app).toEqual([vagas, ok, err]);
    u();
    expect(cancelados).toHaveLength(2);
  });

  it('opções e observador do app passam intactos (sem cópia que perca métodos)', () => {
    class Obs { next() {} error() {} complete() {} }
    const o = new Obs(), opts = { includeMetadataChanges: true };
    fb.onSnapshot(vagas, o);
    fb.onSnapshot(vagas, opts, o);
    expect(chamadas.filter(c => c[1] === o || c[2] === o).map(c => c.slice(1))).toEqual([[o], [opts, o]]);
  });

  it('a espiã conta a 1ª resposta do servidor inteira (na ação que abriu) e depois só o que mudou ("ao vivo"); cache não conta', () => {
    L.marcarOrigem('tela #/vagas');
    fb.onSnapshot(vagas, () => {});
    L.marcarOrigem('clique Outra coisa'); // a pessoa seguiu; a resposta ainda é de quem abriu
    const espia = chamadas.find(c => c[1]?.includeMetadataChanges === true)!;
    const cb = espia[2];
    cb({ metadata: { fromCache: true }, size: 50, docChanges: () => new Array(50) });  // cache: grátis
    cb({ metadata: { fromCache: false }, size: 50, docChanges: () => [] });              // servidor confirma, sem mudança
    cb({ metadata: { fromCache: false }, size: 51, docChanges: () => [1, 2] });          // 2 mudaram
    // 1ª resposta: teto 50 (a lista), piso 0 (nada mudou em relação ao cache).
    expect(L.esvaziarLeituras()).toEqual([
      { q: 'vagas', o: 'tela #/vagas', a: 1, s: 1, d: 50, dm: 0, g: 0, gd: 0 },
      { q: 'vagas', o: 'ao vivo', a: 0, s: 1, d: 2, dm: 2, g: 0, gd: 0 },
    ]);
  });

  it('erro do app sobe igual; erro da espiã não chega ao app', () => {
    const err = vi.fn();
    fb.onSnapshot(vagas, () => { throw new Error('app'); }, err);
    const app = chamadas.find(c => c[2] === err)!;
    expect(() => app[1]({})).toThrow('app');
    const espia = chamadas.find(c => c[1]?.includeMetadataChanges === true)!;
    expect(() => espia[3](new Error('x'))).not.toThrow();
    expect(err).not.toHaveBeenCalled();
  });

  it('getDocs: mesmo snapshot, erro propagado, contado na ação de quando foi pedido', async () => {
    L.marcarOrigem('clique Buscar');
    const p = fb.getDocs({ type: 'query', _query: { path: { segments: ['c'] } } });
    L.marcarOrigem('tela #/vagas'); // mudou de tela antes de a resposta chegar
    const s = await p;
    expect(s.marca).toBe('snap');
    await expect(fb.getDocs('ERRO')).rejects.toThrow('boom');
    expect(L.esvaziarLeituras()).toEqual([{ q: 'c', o: 'clique Buscar', a: 0, s: 0, d: 0, dm: 0, g: 1, gd: 3 }]);
  });
});
