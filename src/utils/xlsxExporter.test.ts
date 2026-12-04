/**
 * Auditoria das planilhas baixadas (04/12/2026): exportToXlsx avisa o
 * registrador depois do download, sem nomes — e a falha do registro não vira
 * "não foi possível gerar o arquivo" (o arquivo já saiu).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const baixados: string[] = [];
vi.mock('write-excel-file/browser', () => ({ default: () => ({ toFile: async (nome: string) => { baixados.push(nome); } }) }));

const { exportToXlsx, exportarAbas, definirRegistroDeExportacao } = await import('./xlsxExporter');
const linhas = [[{ value: 'Ana' }], [{ value: 'Bia' }]] as any;
const colunas = [{ title: 'Nome', width: 20 }];

describe('registro das planilhas baixadas', () => {
  beforeEach(() => { baixados.length = 0; definirRegistroDeExportacao(null); });

  it('depois do download, registra módulo, arquivo e quantas linhas — sem o conteúdo', async () => {
    const registrar = vi.fn(async () => {});
    definirRegistroDeExportacao(registrar);
    await exportToXlsx('entrevistas.xlsx', colunas, linhas, { sheet: 'Entrevistas' });
    expect(baixados).toEqual(['entrevistas.xlsx']);
    expect(registrar).toHaveBeenCalledWith({ modulo: 'Entrevistas', arquivo: 'entrevistas.xlsx', linhas: 2 });
    expect(JSON.stringify(registrar.mock.calls)).not.toMatch(/Ana|Bia/);
  });

  it('registro que falha não faz a exportação "falhar" (o arquivo já saiu)', async () => {
    const alerta = vi.fn();
    (globalThis as any).window = { alert: alerta };
    definirRegistroDeExportacao(async () => { throw new Error('permission-denied'); });
    await expect(exportToXlsx('vagas.xlsx', colunas, linhas, { sheet: 'Vagas' })).resolves.toBeUndefined();
    expect(baixados).toEqual(['vagas.xlsx']);
    expect(alerta).toHaveBeenCalledWith(expect.stringMatching(/foi baixada, mas o registro/));
  });

  it('sem registrador (fora do App) só baixa', async () => {
    await exportToXlsx('turnover.xlsx', colunas, linhas, { sheet: 'Turnover' });
    expect(baixados).toEqual(['turnover.xlsx']);
  });

  it('o Excel do mês (exportarAbas) não registra de novo — ele já registra o dele', async () => {
    const registrar = vi.fn(async () => {});
    definirRegistroDeExportacao(registrar);
    await exportarAbas('indicadores.xlsx', []);
    expect(registrar).not.toHaveBeenCalled();
  });
});
