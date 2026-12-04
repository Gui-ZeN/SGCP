/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Exportador .xlsx genérico (write-excel-file/browser). Centraliza o estilo de
 * cabeçalho, a primeira linha fixa e o download (.toFile) usados no relatório de
 * vagas, para reuso nos demais módulos (entrevistas, treinamentos, turnover).
 */

import writeXlsxFile from 'write-excel-file/browser';

export interface XlsxColumn {
  title: string;
  width: number;
}

/** Célula tipada do write-excel-file (type = String/Number/Date; value pode ser null = vazio). */
export interface XlsxCell {
  type?: any;
  value: any;
}

const HEADER_STYLE = {
  fontWeight: 'bold' as const,
  textColor: '#ffffff',
  backgroundColor: '#1e293b',
  align: 'center' as const,
  alignVertical: 'center' as const
};

/**
 * Auditoria das planilhas baixadas (revisão de segurança, 04/12/2026): as
 * exportações levam nomes (entrevistas de desligamento, consultas, vagas…) e
 * não deixavam rastro. O App liga aqui o `logAction` (ação EXPORTOU, sem nomes:
 * só o arquivo e quantas linhas); fora do App (testes, demo) fica desligado.
 */
export type RegistroDeExportacao = (info: { modulo: string; arquivo: string; linhas: number }) => Promise<void>;
let registrar: RegistroDeExportacao | null = null;
export const definirRegistroDeExportacao = (f: RegistroDeExportacao | null) => { registrar = f; };

/**
 * Gera e baixa um .xlsx formatado. `columns` define títulos/larguras; `rows` são
 * as linhas de dados (cada uma um array de células na mesma ordem das colunas).
 * Lança em caso de erro — o chamador trata (toast/alert). O registro do
 * download, se falhar, só avisa: o arquivo já saiu.
 * ⚠️ O NOME do arquivo vai para o log de auditoria: nunca ponha nele nome de
 * pessoa (hoje são todos nome fixo + data). E exportação nova passa por aqui
 * ou por `exportarAbas` — chamar o write-excel-file direto sai sem registro.
 */
export async function exportToXlsx(
  fileName: string,
  columns: XlsxColumn[],
  rows: XlsxCell[][],
  opts?: { sheet?: string }
): Promise<void> {
  const headerRow = columns.map(c => ({ value: c.title, ...HEADER_STYLE }));
  await writeXlsxFile([headerRow, ...rows] as any, {
    columns: columns.map(c => ({ width: c.width })),
    sheet: opts?.sheet || 'Dados',
    stickyRowsCount: 1
  }).toFile(fileName);
  if (!registrar) return;
  try {
    await registrar({ modulo: opts?.sheet || 'Dados', arquivo: fileName, linhas: rows.length });
  } catch (e) {
    console.error('Registro da exportação falhou:', e);
    try { window.alert('A planilha foi baixada, mas o registro do download no histórico falhou. Avise o administrador.'); } catch { /* sem janela */ }
  }
}

/** Várias abas num arquivo só (ex.: utils/excelDoMes.ts). Lança em caso de erro. */
export async function exportarAbas(fileName: string, abas: { sheet: string; columns: { width: number }[]; data: XlsxCell[][]; stickyRowsCount?: number }[]): Promise<void> {
  await writeXlsxFile(abas as any).toFile(fileName);
}
