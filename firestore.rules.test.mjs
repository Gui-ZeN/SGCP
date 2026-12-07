/**
 * Testes das Firestore Rules do SGCP.
 *
 * Pré-requisitos:
 *   npm i -D @firebase/rules-unit-testing
 *   npm i -g firebase-tools        (ou use npx)
 *
 * Executar (sobe o emulador, roda os testes e derruba):
 *   firebase emulators:exec --only firestore "node firestore.rules.test.mjs"
 */

import { readFileSync } from "node:fs";
import assert from "node:assert";
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
} from "@firebase/rules-unit-testing";
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  writeBatch,
  deleteDoc,
  collection,
  query,
  where,
  getDocs,
  serverTimestamp,
  Timestamp,
} from "firebase/firestore";

const PROJECT_ID = "sgcp-rules-test";
const rules = readFileSync("firestore.rules", "utf8");

const ADMIN_EMAIL = "guizen2006@gmail.com";
const ANALISTA_EMAIL = "analista@empresa.com";
const ADMIN_DOC_EMAIL = "chefe@empresa.com";
const VIEWER_EMAIL = "viewer@empresa.com";
const COORDENADOR_EMAIL = "coord@empresa.com";
const COORD_UNI_EMAIL = "coorduni@empresa.com";
const STRANGER_EMAIL = "fulano@empresa.com"; // verificado, mas sem registro

let testEnv;

// --- contextos ---
const ctx = {
  unauth: () => testEnv.unauthenticatedContext().firestore(),
  user: (email) =>
    testEnv
      .authenticatedContext(email, { email, email_verified: true, firebase: { sign_in_provider: "google.com" } })
      .firestore(),
  unverified: (email) =>
    testEnv
      .authenticatedContext(email, { email, email_verified: false, firebase: { sign_in_provider: "google.com" } })
      .firestore(),
  // E-mail verificado, mas entrou por outro provedor (07/12/2026: só Google).
  provedor: (email, sign_in_provider) =>
    testEnv
      .authenticatedContext(email, { email, email_verified: true, firebase: { sign_in_provider } })
      .firestore(),
};

async function seed() {
  await testEnv.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    await setDoc(doc(db, "setores", "sTI"), { nome: "TI" });
    // Sem bootstrap por e-mail: o admin precisa estar registrado em `usuarios`.
    await setDoc(doc(db, "usuarios", ADMIN_EMAIL), {
      email: ADMIN_EMAIL,
      role: "Administrador",
      sede: "DT",
    });
    await setDoc(doc(db, "usuarios", ANALISTA_EMAIL), {
      email: ANALISTA_EMAIL,
      role: "Analista",
      sede: "DT",
    });
    await setDoc(doc(db, "usuarios", ADMIN_DOC_EMAIL), {
      email: ADMIN_DOC_EMAIL,
      role: "Administrador",
      sede: "DT",
    });
    await setDoc(doc(db, "usuarios", VIEWER_EMAIL), {
      email: VIEWER_EMAIL,
      role: "Visualizador",
      sede: "",
    });
    await setDoc(doc(db, "usuarios", COORDENADOR_EMAIL), {
      email: COORDENADOR_EMAIL,
      role: "Coordenador",
      sede: "DT",
      // sem `unidade` de propósito: docs antigos devem contar como Colégio
    });
    await setDoc(doc(db, "usuarios", COORD_UNI_EMAIL), {
      email: COORD_UNI_EMAIL,
      role: "Coordenador",
      sede: "PE",
      unidade: "universidade",
    });
    // Analista da Universidade: alvo dos testes de "coordenador mexe em usuário
    // da outra unidade" (auditoria de 14/10/2026).
    await setDoc(doc(db, "usuarios", "anauni@empresa.com"), {
      email: "anauni@empresa.com",
      role: "Analista",
      sede: "PE",
      unidade: "universidade",
    });
    // dados existentes para testes de leitura/update
    await setDoc(doc(db, "vagas", "v1"), { codigo: 1001, vaga: "Dev", status: "ABERTA", escopo: "colegio" });
    await setDoc(doc(db, "entrevistas", "e1"), { codigo: 301, colaborador: "X", dataEntrevista: "01/01/2026", escopo: "colegio" });
    // Isolamento no servidor (14/10/2026): um registro de cada unidade.
    await setDoc(doc(db, "entrevistas", "eUni"), { codigo: 401, colaborador: "Saiu da Uni", dataEntrevista: "01/02/2026", escopo: "universidade" });
    await setDoc(doc(db, "entrevistas", "eLegada"), { codigo: 402, colaborador: "Sem escopo", dataEntrevista: "01/03/2026" });
    await setDoc(doc(db, "candidatos", "cUni"), { selecaoId: "sUni", data: "01/02/2026", nome: "Candidata da Uni", resultado: "aprovado", escopo: "universidade" });
    // Presença em treinamento (28/10/2026): uma turma de cada unidade, e a presença já gravada de cada.
    await setDoc(doc(db, "treinamentos", "tCol"), { tema: "NR 35", escopo: "colegio", infra: true });
    await setDoc(doc(db, "presencas", "tCol"), { escopo: "colegio", participantes: [{ matricula: "1", nome: "Ana", sede: "DT1" }], atualizadoEm: "2026-10-28" });
    await setDoc(doc(db, "presencas", "daUni"), { escopo: "universidade", participantes: [], atualizadoEm: "2026-10-28" });
    await setDoc(doc(db, "presencas", "legada"), { participantes: [] });
    await setDoc(doc(db, "sedes", "s1"), { nome: "DT", regiao: "Sudeste" });
    await setDoc(doc(db, "sedes", "sUni"), { nome: "PE", regiao: "Universidade" });
    // sede legada sem o campo `regiao`: a regra nao pode ESTOURAR por causa disso
    await setDoc(doc(db, "sedes", "sLegada"), { nome: "ANTIGA" });
    await seedRelato(db);
    await setDoc(doc(db, "logs", "l1"), { timestamp: "t", usuario: "x", acao: "CRIOU", modulo: "Vagas", detalhes: "d", escopo: "colegio" });
    await setDoc(doc(db, "logs", "lUni"), { timestamp: "t", usuario: "x", acao: "EXCLUIU", modulo: "Entrevistas", detalhes: "desligado da Uni", escopo: "universidade" });
    await setDoc(doc(db, "logs", "lLegado"), { timestamp: "t", usuario: "x", acao: "CRIOU", modulo: "Vagas", detalhes: "d" });
    await setDoc(doc(db, "logs", "lDoAnalista"), { timestamp: "t", usuario: ANALISTA_EMAIL, acao: "CRIOU", modulo: "Vagas", detalhes: "d" });
    await setDoc(doc(db, "funcionarios", "fn1"), { nome: "Ana", dataNascimento: "24/06/1990", sede: "DT", escopo: "colegio" });
    await setDoc(doc(db, "vagas", "uni-1"), { codigo: 9001, vaga: "NPJ", status: "ABERTA", origem: "planilha-universidade", escopo: "universidade" });
    await setDoc(doc(db, "vagas", "uni-del"), { codigo: 9009, vaga: "Del", status: "ABERTA", origem: "planilha-universidade", escopo: "universidade" });
    // Fase 3 do isolamento (14/10/2026): um registro da Universidade por coleção
    // e o contador único dos números.
    for (const col of ["funcionarios", "experiencia", "treinamentos", "integracoes", "organograma", "selecoes", "atividades", "turnover"]) {
      await setDoc(doc(db, col, "daUni"), { nome: "Pessoa da Uni", sede: "PE", escopo: "universidade" });
      await setDoc(doc(db, col, "semEscopo"), { nome: "Legado", sede: "DT" });
    }
    await setDoc(doc(db, "contadores", "vagas"), { ultimo: 2000 });
    await setDoc(doc(db, "diario", "anauni@empresa.com__2026-10-14"), { email: "anauni@empresa.com", data: "14/10/2026", contagens: {}, escopo: "universidade" });
    await setDoc(doc(db, "diario", "x@empresa.com__2026-10-14"), { email: "x@empresa.com", data: "14/10/2026", contagens: { testes: 3 }, escopo: "colegio" });
  });
}

const cases = [];
function test(name, fn) {
  cases.push([name, fn]);
}

// ---------------------------------------------------------------------------
//  VAGAS — leitura pública (exceção temporária), escrita só editor
// ---------------------------------------------------------------------------
test("vagas: leitura SEM auth é NEGADA (integração externa usa service account/IAM)", () =>
  assertFails(getDoc(doc(ctx.unauth(), "vagas", "v1"))));

test("vagas: leitura por usuário do app (provisionado) é permitida", () =>
  assertSucceeds(getDoc(doc(ctx.user(ANALISTA_EMAIL), "vagas", "v1"))));

test("vagas: leitura por conta Google verificada porém NÃO provisionada é negada", () =>
  assertFails(getDoc(doc(ctx.user(STRANGER_EMAIL), "vagas", "v1"))));

test("vagas: escrita SEM auth é negada", () =>
  assertFails(setDoc(doc(ctx.unauth(), "vagas", "v2"), { codigo: 2, vaga: "Y", status: "ABERTA" })));

test("vagas: analista pode escrever", () =>
  assertSucceeds(setDoc(doc(ctx.user(ANALISTA_EMAIL), "vagas", "v3"), { codigo: 3, vaga: "Z", status: "ABERTA", escopo: "colegio" })));

test("vagas: visualizador NÃO pode escrever", () =>
  assertFails(setDoc(doc(ctx.user(VIEWER_EMAIL), "vagas", "v4"), { codigo: 4, vaga: "W", status: "ABERTA" })));

test("vagas: usuário verificado sem registro NÃO pode escrever", () =>
  assertFails(setDoc(doc(ctx.user(STRANGER_EMAIL), "vagas", "v5"), { codigo: 5, vaga: "Q", status: "ABERTA" })));

// --- Vagas de planilha: SISTEMA é o dono (editor gerencia; origem não pode ser forjada) ---
// A vaga da planilha é da Universidade: quem a edita é o RH de lá.
test("vagas planilha: analista da Universidade PODE editar status (origem inalterada)", () =>
  assertSucceeds(setDoc(doc(ctx.user("anauni@empresa.com"), "vagas", "uni-1"), { codigo: 9001, vaga: "NPJ", status: "PAUSADA", origem: "planilha-universidade", escopo: "universidade" })));

test("vagas planilha: analista da Universidade PODE excluir (delete = editor)", () =>
  assertSucceeds(deleteDoc(doc(ctx.user("anauni@empresa.com"), "vagas", "uni-del"))));

test("vagas planilha: analista NÃO pode forjar origem na criação", () =>
  assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "vagas", "uni-fake"), { codigo: 9002, vaga: "Fake", status: "ABERTA", origem: "planilha-universidade", escopo: "colegio" })));

test("vagas: analista NÃO pode MUDAR a origem de uma vaga (anti-forja no update)", () =>
  assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "vagas", "v1"), { codigo: 1001, vaga: "Dev", status: "ABERTA", origem: "planilha-universidade", escopo: "colegio" })));

test("vagas planilha: admin PODE editar", () =>
  assertSucceeds(setDoc(doc(ctx.user(ADMIN_EMAIL), "vagas", "uni-1"), { codigo: 9001, vaga: "NPJ ajustada", status: "ABERTA", origem: "planilha-universidade", escopo: "universidade" })));

test("vagas comuns: analista segue editando normalmente", () =>
  assertSucceeds(setDoc(doc(ctx.user(ANALISTA_EMAIL), "vagas", "v1"), { codigo: 1001, vaga: "Dev Pleno", status: "ABERTA", escopo: "colegio" })));

// ---------------------------------------------------------------------------
//  ENTREVISTAS — dados pessoais: leitura só verificado
// ---------------------------------------------------------------------------
test("entrevistas: leitura SEM auth é negada", () =>
  assertFails(getDoc(doc(ctx.unauth(), "entrevistas", "e1"))));

test("entrevistas: leitura por usuário verificado é permitida", () =>
  assertSucceeds(getDoc(doc(ctx.user(VIEWER_EMAIL), "entrevistas", "e1"))));

test("entrevistas: leitura por usuário NÃO verificado é negada", () =>
  assertFails(getDoc(doc(ctx.unverified(STRANGER_EMAIL), "entrevistas", "e1"))));

test("entrevistas: leitura por conta Google verificada porém NÃO provisionada é negada", () =>
  assertFails(getDoc(doc(ctx.user(STRANGER_EMAIL), "entrevistas", "e1"))));

// Só login pelo Google (07/12/2026): e-mail verificado e cadastrado não basta
// se a sessão veio de outro provedor.
test("só Google: Admin cadastrado e verificado, entrando por e-mail/senha, NÃO lê nem grava", async () => {
  for (const p of ["password", "emailLink", "phone", "anonymous", "custom", "github.com"]) {
    const db = ctx.provedor(ADMIN_EMAIL, p);
    await assertFails(getDoc(doc(db, "entrevistas", "e1")));
    await assertFails(getDoc(doc(db, "usuarios", ADMIN_EMAIL)));
    await assertFails(setDoc(doc(db, "usuarios", "novo@empresa.com"), { email: "novo@empresa.com", role: "Administrador", sede: "DT" }));
  }
});
test("só Google: Analista por 'password' NÃO escreve; o mesmo por 'google.com' escreve", async () => {
  const dados = { codigo: 309, colaborador: "W", dataEntrevista: "09/09/2026", escopo: "colegio" };
  await assertFails(setDoc(doc(ctx.provedor(ANALISTA_EMAIL, "password"), "entrevistas", "eProv"), dados));
  await assertSucceeds(setDoc(doc(ctx.provedor(ANALISTA_EMAIL, "google.com"), "entrevistas", "eProv"), dados));
});

test("entrevistas: analista pode escrever", () =>
  assertSucceeds(setDoc(doc(ctx.user(ANALISTA_EMAIL), "entrevistas", "e2"), { codigo: 302, colaborador: "Y", dataEntrevista: "02/02/2026", escopo: "colegio" })));

test("entrevistas: visualizador NÃO pode escrever", () =>
  assertFails(setDoc(doc(ctx.user(VIEWER_EMAIL), "entrevistas", "e3"), { codigo: 303, colaborador: "Z", dataEntrevista: "03/03/2026", escopo: "colegio" })));

// ---------------------------------------------------------------------------
//  FUNCIONÁRIOS (roster / aniversários) — leitura app user; escrita editor
// --- Fase 3 do isolamento (14/10/2026): as demais coleções operacionais.
for (const col of ["funcionarios", "experiencia", "treinamentos", "integracoes", "organograma", "selecoes", "atividades", "turnover", "vagas"]) {
  if (col !== "vagas") {
    test(`isolamento: Colégio NÃO lê ${col} da Universidade`, () =>
      assertFails(getDoc(doc(ctx.user(ANALISTA_EMAIL), col, "daUni"))));
    test(`isolamento: Universidade lê ${col} da Universidade`, () =>
      assertSucceeds(getDoc(doc(ctx.user("anauni@empresa.com"), col, "daUni"))));
    test(`isolamento: Colégio NÃO apaga ${col} da Universidade`, () =>
      assertFails(deleteDoc(doc(ctx.user(ANALISTA_EMAIL), col, "daUni"))));
    test(`isolamento: Colégio NÃO puxa ${col} da Universidade para si`, () =>
      assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), col, "daUni"), { nome: "Pessoa da Uni", sede: "PE", escopo: "colegio" })));
    test(`isolamento: ${col} sem escopo só o admin lê`, async () => {
      await assertFails(getDoc(doc(ctx.user(ANALISTA_EMAIL), col, "semEscopo")));
      await assertSucceeds(getDoc(doc(ctx.user(ADMIN_EMAIL), col, "semEscopo")));
    });
  }
  test(`isolamento: ${col} sem filtro é negado para quem não é admin`, () =>
    assertFails(getDocs(collection(ctx.user(ANALISTA_EMAIL), col))));
  test(`isolamento: ${col} filtrado pela própria unidade é permitido`, () =>
    assertSucceeds(getDocs(query(collection(ctx.user(ANALISTA_EMAIL), col), where("escopo", "==", "colegio")))));
  test(`isolamento: Colégio NÃO cria ${col} na Universidade`, () =>
    assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), col, "invadido"), { nome: "X", sede: "PE", escopo: "universidade" })));
  test(`isolamento: ${col} sem escopo é recusado para quem não é admin`, () =>
    assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), col, "semNada"), { nome: "X", sede: "DT" })));
}

test("isolamento: Colégio NÃO lê vaga da Universidade", () =>
  assertFails(getDoc(doc(ctx.user(ANALISTA_EMAIL), "vagas", "uni-1"))));

test("isolamento: admin grava em qualquer unidade", () =>
  assertSucceeds(setDoc(doc(ctx.user(ADMIN_EMAIL), "experiencia", "admUni"), { nome: "X", sede: "PE", escopo: "universidade" })));

test("isolamento: admin NÃO grava escopo inválido", () =>
  assertFails(setDoc(doc(ctx.user(ADMIN_EMAIL), "experiencia", "admRuim"), { nome: "X", sede: "PE", escopo: "COLEGIO" })));

// Contador único dos números de vaga/treinamento.
test("contador: editor lê e sobe", async () => {
  await assertSucceeds(getDoc(doc(ctx.user("anauni@empresa.com"), "contadores", "vagas")));
  await assertSucceeds(updateDoc(doc(ctx.user(ANALISTA_EMAIL), "contadores", "vagas"), { ultimo: 2003 }));
});
test("contador: NÃO salta para um número gigante (travaria a numeração)", () =>
  assertFails(updateDoc(doc(ctx.user(ANALISTA_EMAIL), "contadores", "vagas"), { ultimo: 9007199254740 })));
test("contador: NÃO desce", () =>
  assertFails(updateDoc(doc(ctx.user(ANALISTA_EMAIL), "contadores", "vagas"), { ultimo: 5 })));
test("contador: visualizador NÃO mexe", () =>
  assertFails(updateDoc(doc(ctx.user(VIEWER_EMAIL), "contadores", "vagas"), { ultimo: 9999 })));
test("contador: ninguém cria contador novo pelo app", () =>
  assertFails(setDoc(doc(ctx.user(ADMIN_EMAIL), "contadores", "outro"), { ultimo: 1 })));

// Diário: o Resumo do Dia é do Colégio.
test("diario: Universidade NÃO lê o diário de outra pessoa", () =>
  assertFails(getDoc(doc(ctx.user("anauni@empresa.com"), "diario", "x@empresa.com__2026-10-14"))));
test("diario: Universidade lê o próprio", () =>
  assertSucceeds(getDoc(doc(ctx.user("anauni@empresa.com"), "diario", "anauni@empresa.com__2026-10-14"))));
test("diario: Colégio lê o da equipe", () =>
  assertSucceeds(getDoc(doc(ctx.user(ANALISTA_EMAIL), "diario", "x@empresa.com__2026-10-14"))));
test("diario: Colégio NÃO lê o diário de alguém da Universidade", () =>
  assertFails(getDoc(doc(ctx.user(ANALISTA_EMAIL), "diario", "anauni@empresa.com__2026-10-14"))));
test("diario: Colégio lista os do Colégio (filtro pela unidade)", () =>
  assertSucceeds(getDocs(query(collection(ctx.user(ANALISTA_EMAIL), "diario"), where("escopo", "==", "colegio")))));
test("diario: NÃO grava o próprio dia em nome da outra unidade", () =>
  assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "diario", "analista@empresa.com__2026-10-15"),
    { email: ANALISTA_EMAIL, data: "15/10/2026", contagens: {}, escopo: "universidade" })));

// Usuários (auditoria, item 9): a lista inteira só para o Admin.
test("usuarios: Colégio NÃO lê o cadastro de alguém da Universidade", () =>
  assertFails(getDoc(doc(ctx.user(ANALISTA_EMAIL), "usuarios", "anauni@empresa.com"))));
test("usuarios: Colégio NÃO lista todos os usuários", () =>
  assertFails(getDocs(collection(ctx.user(ANALISTA_EMAIL), "usuarios"))));
test("usuarios: lista da própria unidade é permitida", () =>
  assertSucceeds(getDocs(query(collection(ctx.user("anauni@empresa.com"), "usuarios"), where("unidade", "==", "universidade")))));
test("usuarios: admin lista todos", () =>
  assertSucceeds(getDocs(collection(ctx.user(ADMIN_EMAIL), "usuarios"))));

// E-mail não verificado não herda papel (defesa em profundidade).
test("auth: admin com e-mail NÃO verificado não é admin", () =>
  assertFails(getDoc(doc(ctx.unverified(ADMIN_EMAIL), "logs", "l1"))));

// Cadastro sem unidade é recusado.
test("usuarios: cadastro SEM unidade é recusado", () =>
  assertFails(setDoc(doc(ctx.user(ADMIN_EMAIL), "usuarios", "semunidade@empresa.com"), { email: "semunidade@empresa.com", role: "Analista", sede: "DT" })));

// ---------------------------------------------------------------------------
test("funcionarios: leitura SEM auth é negada (dado pessoal)", () =>
  assertFails(getDoc(doc(ctx.unauth(), "funcionarios", "fn1"))));

test("funcionarios: leitura por usuário do app é permitida", () =>
  assertSucceeds(getDoc(doc(ctx.user(VIEWER_EMAIL), "funcionarios", "fn1"))));

test("funcionarios: analista (editor) pode escrever", () =>
  assertSucceeds(setDoc(doc(ctx.user(ANALISTA_EMAIL), "funcionarios", "fn2"), { nome: "Bia", dataNascimento: "01/01/1991", sede: "DT", escopo: "colegio" })));

test("funcionarios: visualizador NÃO pode escrever", () =>
  assertFails(setDoc(doc(ctx.user(VIEWER_EMAIL), "funcionarios", "fn3"), { nome: "Caio", dataNascimento: "02/02/1992", sede: "DT" })));

test("integracoes: leitura SEM auth é negada", () =>
  assertFails(getDoc(doc(ctx.unauth(), "integracoes", "i1"))));

test("integracoes: analista (editor) pode escrever", () =>
  assertSucceeds(setDoc(doc(ctx.user(ANALISTA_EMAIL), "integracoes", "i1"), { nome: "Ana", sede: "PARQUE ECOLÓGICO", status: "Realizado", escopo: "colegio" })));

test("integracoes: visualizador NÃO pode escrever", () =>
  assertFails(setDoc(doc(ctx.user(VIEWER_EMAIL), "integracoes", "i2"), { nome: "Bia", sede: "ALDEOTA", status: "Não realizado" })));

// --- consultas (solicitacao de especialidade pelo funcionario, modulo do Colegio) ---
const consultaValida = { funcionario: "Marcos Silva", especialidade: "Ortodontia",
  dataSolicitacao: "10/08/2026", status: "No aguardo", dataAtendimento: "" };

test("consultas: leitura SEM auth é negada (nome de colaborador é dado pessoal)", () =>
  assertFails(getDoc(doc(ctx.unauth(), "consultas", "c1"))));

test("consultas: analista (editor) pode criar", () =>
  assertSucceeds(setDoc(doc(ctx.user(ANALISTA_EMAIL), "consultas", "c1"), consultaValida)));

test("consultas: usuário do app lê", () =>
  assertSucceeds(getDoc(doc(ctx.user(VIEWER_EMAIL), "consultas", "c1"))));

test("consultas: coordenador (editor) pode marcar como atendida", () =>
  assertSucceeds(setDoc(doc(ctx.user(COORDENADOR_EMAIL), "consultas", "c1"),
    Object.assign({}, consultaValida, { status: "Atendido", dataAtendimento: "15/08/2026" }))));

test("consultas: visualizador NÃO pode escrever", () =>
  assertFails(setDoc(doc(ctx.user(VIEWER_EMAIL), "consultas", "c2"), consultaValida)));

test("consultas: conta verificada porém NÃO provisionada não lê nem escreve", async () => {
  await assertFails(getDoc(doc(ctx.user(STRANGER_EMAIL), "consultas", "c1")));
  await assertFails(setDoc(doc(ctx.user(STRANGER_EMAIL), "consultas", "c3"), consultaValida));
});

test("consultas: anônimo NÃO pode criar (não é formulário público)", () =>
  assertFails(setDoc(doc(ctx.unauth(), "consultas", "c4"), consultaValida)));

// ---------------------------------------------------------------------------
//  USUÁRIOS — escrita só admin (+validação)
// ---------------------------------------------------------------------------
test("usuarios: analista NÃO pode criar usuário", () =>
  assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "usuarios", "novo@empresa.com"), { email: "novo@empresa.com", role: "Analista", sede: "DT" })));

test("usuarios: admin (registrado) pode criar usuário", () =>
  assertSucceeds(setDoc(doc(ctx.user(ADMIN_EMAIL), "usuarios", "novo2@empresa.com"), { email: "novo2@empresa.com", role: "Analista", sede: "DT", unidade: "colegio" })));

test("usuarios: admin (por papel) pode criar usuário", () =>
  assertSucceeds(setDoc(doc(ctx.user(ADMIN_DOC_EMAIL), "usuarios", "novo3@empresa.com"), { email: "novo3@empresa.com", role: "Visualizador", sede: "", unidade: "colegio" })));

test("usuarios: admin pode gravar role Coordenador", () =>
  assertSucceeds(setDoc(doc(ctx.user(ADMIN_EMAIL), "usuarios", "coord@empresa.com"), { email: "coord@empresa.com", role: "Coordenador", sede: "DT", unidade: "colegio" })));

test("usuarios: admin NÃO pode gravar role inválido", () =>
  assertFails(setDoc(doc(ctx.user(ADMIN_EMAIL), "usuarios", "novo4@empresa.com"), { email: "novo4@empresa.com", role: "Hacker", sede: "DT" })));

// --- Coordenador (admin regional do Colégio) ---
test("usuarios: coordenador PODE criar Analista", () =>
  assertSucceeds(setDoc(doc(ctx.user(COORDENADOR_EMAIL), "usuarios", "novoana@empresa.com"), { email: "novoana@empresa.com", role: "Analista", sede: "DT", unidade: "colegio" })));

test("usuarios: coordenador NÃO pode criar Administrador (sem escalonar)", () =>
  assertFails(setDoc(doc(ctx.user(COORDENADOR_EMAIL), "usuarios", "novoadm@empresa.com"), { email: "novoadm@empresa.com", role: "Administrador", sede: "DT" })));

test("usuarios: coordenador NÃO pode editar um Administrador", () =>
  assertFails(setDoc(doc(ctx.user(COORDENADOR_EMAIL), "usuarios", ADMIN_DOC_EMAIL), { email: ADMIN_DOC_EMAIL, role: "Analista", sede: "DT" })));

test("sedes: coordenador PODE criar sede do Colégio", () =>
  assertSucceeds(setDoc(doc(ctx.user(COORDENADOR_EMAIL), "sedes", "sNova"), { nome: "Nova", regiao: "Sul" })));

test("sedes: coordenador NÃO pode criar sede da Universidade", () =>
  assertFails(setDoc(doc(ctx.user(COORDENADOR_EMAIL), "sedes", "sUni2"), { nome: "Campus", regiao: "Universidade" })));

test("sedes: coordenador NÃO pode excluir sede da Universidade", () =>
  assertFails(deleteDoc(doc(ctx.user(COORDENADOR_EMAIL), "sedes", "sUni"))));

test("sedes: coordenador NÃO pode criar/editar Cargos (cadastro global)", () =>
  assertFails(setDoc(doc(ctx.user(COORDENADOR_EMAIL), "cargos", "c99"), { nome: "X" })));

// Setor nasce no formulário de nova vaga: quem abre vaga declara o setor que
// falta. Renomear e apagar mexem no que já foi contado — só Admin.
test("setores: analista PODE criar setor (só o nome)", () =>
  assertSucceeds(setDoc(doc(ctx.user(ANALISTA_EMAIL), "setores", "sNovo"), { nome: "Nutrição" })));

test("setores: coordenador PODE criar setor", () =>
  assertSucceeds(setDoc(doc(ctx.user(COORDENADOR_EMAIL), "setores", "sNovo2"), { nome: "Enfermaria" })));

test("setores: visualizador NÃO cria setor", () =>
  assertFails(setDoc(doc(ctx.user(VIEWER_EMAIL), "setores", "sNovo3"), { nome: "X" })));

test("setores: analista NÃO cria setor com campo a mais nem nome vazio", async () => {
  await assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "setores", "sNovo4"), { nome: "X", ativo: true }));
  await assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "setores", "sNovo5"), { nome: "" }));
});

test("setores: analista NÃO renomeia nem apaga setor", async () => {
  await assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "setores", "sTI"), { nome: "Tecnologia" }));
  await assertFails(deleteDoc(doc(ctx.user(ANALISTA_EMAIL), "setores", "sTI")));
});

// Candidatos: nome de quem NÃO é funcionário + resultado de teste psicológico.
// Todo o RH lê e grava; Visualizador nem lê (decisão de 23/09/2026).
const candidato = { selecaoId: "s1", data: "23/09/2026", nome: "Fulana de Tal", resultado: "ausente", escopo: "colegio" };

test("candidatos: analista cria e lê", async () => {
  await assertSucceeds(setDoc(doc(ctx.user(ANALISTA_EMAIL), "candidatos", "c1"), candidato));
  await assertSucceeds(getDoc(doc(ctx.user(ANALISTA_EMAIL), "candidatos", "c1")));
});

test("candidatos: coordenador cria", () =>
  assertSucceeds(setDoc(doc(ctx.user(COORDENADOR_EMAIL), "candidatos", "c2"), candidato)));

test("candidatos: visualizador NÃO lê nem grava", async () => {
  await assertFails(getDoc(doc(ctx.user(VIEWER_EMAIL), "candidatos", "c1")));
  await assertFails(setDoc(doc(ctx.user(VIEWER_EMAIL), "candidatos", "c3"), candidato));
});

test("candidatos: sem nome ou sem dia de seleção é recusado", async () => {
  await assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "candidatos", "c4"), { ...candidato, nome: "" }));
  await assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "candidatos", "c5"), { ...candidato, selecaoId: "" }));
});

test("candidatos: quem não está cadastrado não lê", () =>
  assertFails(getDoc(doc(ctx.user(STRANGER_EMAIL), "candidatos", "c1"))));

test("setores: admin segue renomeando e apagando", async () => {
  await assertSucceeds(setDoc(doc(ctx.user(ADMIN_EMAIL), "setores", "sTI"), { nome: "Tecnologia" }));
  await assertSucceeds(deleteDoc(doc(ctx.user(ADMIN_EMAIL), "setores", "sTI")));
});

// --- Coordenador da UNIVERSIDADE (unidade denormalizada no doc do usuário) ---
test("sedes: coordenador do Colegio edita sede legada (sem campo regiao) sem estourar a regra", () =>
  assertSucceeds(setDoc(doc(ctx.user(COORDENADOR_EMAIL), "sedes", "sLegada"), { nome: "ANTIGA 2" })));

test("usuarios: payload SEM role e' recusado de forma limpa (nao estoura)", () =>
  assertFails(setDoc(doc(ctx.user(ADMIN_EMAIL), "usuarios", "semrole@empresa.com"), { email: "semrole@empresa.com", sede: "DT" })));

test("sedes: coordenador da UNIVERSIDADE pode criar sede da Universidade", () =>
  assertSucceeds(setDoc(doc(ctx.user(COORD_UNI_EMAIL), "sedes", "sUniNova"), { nome: "Campus Novo", regiao: "Universidade" })));

test("sedes: coordenador da UNIVERSIDADE NÃO pode criar sede do Colégio", () =>
  assertFails(setDoc(doc(ctx.user(COORD_UNI_EMAIL), "sedes", "sColNova"), { nome: "Filial", regiao: "Sul" })));

test("sedes: coordenador da UNIVERSIDADE NÃO pode excluir sede do Colégio", () =>
  assertFails(deleteDoc(doc(ctx.user(COORD_UNI_EMAIL), "sedes", "s1"))));

test("usuarios: coordenador da UNIVERSIDADE segue sem poder criar Administrador", () =>
  assertFails(setDoc(doc(ctx.user(COORD_UNI_EMAIL), "usuarios", "novoadm2@empresa.com"), { email: "novoadm2@empresa.com", role: "Administrador", sede: "PE", unidade: "universidade" })));

// --- Auditoria de 14/10/2026: a unidade do coordenador vale no SERVIDOR ---
// Antes, a trava "só a própria unidade" existia só na tela: pelo console, o
// coordenador do Colégio gravava "universidade" no próprio cadastro e passava a
// gerenciar as sedes da Universidade, e mexia em usuários da outra unidade.
test("usuarios: coordenador NÃO muda a própria unidade (ataque 1)", () =>
  assertFails(setDoc(doc(ctx.user(COORDENADOR_EMAIL), "usuarios", COORDENADOR_EMAIL), { email: COORDENADOR_EMAIL, role: "Coordenador", sede: "DT", unidade: "universidade" })));

test("usuarios: coordenador do Colégio NÃO cria usuário da Universidade (ataque 2)", () =>
  assertFails(setDoc(doc(ctx.user(COORDENADOR_EMAIL), "usuarios", "novouni@empresa.com"), { email: "novouni@empresa.com", role: "Analista", sede: "PE", unidade: "universidade" })));

test("usuarios: coordenador do Colégio NÃO puxa usuário da Universidade para o Colégio (ataque 2)", () =>
  assertFails(setDoc(doc(ctx.user(COORDENADOR_EMAIL), "usuarios", "anauni@empresa.com"), { email: "anauni@empresa.com", role: "Visualizador", sede: "DT", unidade: "colegio" })));

test("usuarios: coordenador do Colégio NÃO apaga usuário da Universidade (ataque 2)", () =>
  assertFails(deleteDoc(doc(ctx.user(COORDENADOR_EMAIL), "usuarios", "anauni@empresa.com"))));

// --- Auditoria de 14/10/2026 (ataque 4): isolamento Colégio × Universidade
// NO SERVIDOR. Antes, pelo console, um analista lia (e um editor apagava) as
// entrevistas de desligamento, os candidatos e as consultas da outra unidade.
const ANA_UNI = "anauni@empresa.com";

test("isolamento: analista do Colégio NÃO lê entrevista da Universidade", () =>
  assertFails(getDoc(doc(ctx.user(ANALISTA_EMAIL), "entrevistas", "eUni"))));

test("isolamento: analista do Colégio NÃO apaga entrevista da Universidade", () =>
  assertFails(deleteDoc(doc(ctx.user(ANALISTA_EMAIL), "entrevistas", "eUni"))));

test("isolamento: analista do Colégio NÃO cria entrevista na Universidade", () =>
  assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "entrevistas", "eInvadida"), { codigo: 9, colaborador: "X", dataEntrevista: "01/01/2026", escopo: "universidade" })));

test("isolamento: analista do Colégio NÃO puxa entrevista da Universidade para o Colégio", () =>
  assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "entrevistas", "eUni"), { codigo: 401, colaborador: "Saiu da Uni", dataEntrevista: "01/02/2026", escopo: "colegio" })));

test("isolamento: analista da Universidade lê a entrevista da Universidade", () =>
  assertSucceeds(getDoc(doc(ctx.user(ANA_UNI), "entrevistas", "eUni"))));

test("isolamento: analista da Universidade NÃO lê entrevista do Colégio", () =>
  assertFails(getDoc(doc(ctx.user(ANA_UNI), "entrevistas", "e1"))));

test("isolamento: administrador lê as duas unidades", async () => {
  await assertSucceeds(getDoc(doc(ctx.user(ADMIN_EMAIL), "entrevistas", "eUni")));
  await assertSucceeds(getDoc(doc(ctx.user(ADMIN_EMAIL), "entrevistas", "e1")));
});

test("isolamento: entrevista sem escopo (antes da migração) só o administrador lê", async () => {
  await assertFails(getDoc(doc(ctx.user(ANALISTA_EMAIL), "entrevistas", "eLegada")));
  await assertSucceeds(getDoc(doc(ctx.user(ADMIN_EMAIL), "entrevistas", "eLegada")));
});

test("isolamento: a lista filtrada pela própria unidade é permitida", () =>
  assertSucceeds(getDocs(query(collection(ctx.user(ANALISTA_EMAIL), "entrevistas"), where("escopo", "==", "colegio")))));

test("isolamento: a lista inteira (sem filtro) é negada para quem não é administrador", () =>
  assertFails(getDocs(collection(ctx.user(ANALISTA_EMAIL), "entrevistas"))));

test("isolamento: analista do Colégio NÃO lê candidato da Universidade (resultado de teste)", () =>
  assertFails(getDoc(doc(ctx.user(ANALISTA_EMAIL), "candidatos", "cUni"))));

test("isolamento: analista do Colégio NÃO apaga candidato da Universidade", () =>
  assertFails(deleteDoc(doc(ctx.user(ANALISTA_EMAIL), "candidatos", "cUni"))));

test("isolamento: analista da Universidade lê o candidato da Universidade", () =>
  assertSucceeds(getDoc(doc(ctx.user(ANA_UNI), "candidatos", "cUni"))));

test("isolamento: analista do Colégio NÃO grava candidato na Universidade", () =>
  assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "candidatos", "cInvadido"), { ...candidato, escopo: "universidade" })));

test("isolamento: candidato sem escopo é recusado", () => {
  const { escopo, ...semEscopo } = candidato;
  return assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "candidatos", "cSemEscopo"), semEscopo));
});

test("isolamento: consultas (módulo do Colégio) NÃO são lidas pela Universidade", () =>
  assertFails(getDoc(doc(ctx.user(ANA_UNI), "consultas", "c1"))));

test("isolamento: consultas NÃO são gravadas pela Universidade", () =>
  assertFails(setDoc(doc(ctx.user(ANA_UNI), "consultas", "cUniFalsa"), consultaValida)));

test("isolamento: formulário público sem escopo é recusado", () => {
  const { escopo, ...semEscopo } = entrevistaBase;
  return assertFails(setDoc(doc(ctx.unauth(), "entrevistas", "ePubSemEscopo"), semEscopo));
});

test("usuarios: coordenador da UNIVERSIDADE edita usuário da Universidade", () =>
  assertSucceeds(setDoc(doc(ctx.user(COORD_UNI_EMAIL), "usuarios", "anauni@empresa.com"), { email: "anauni@empresa.com", role: "Analista", sede: "PE", unidade: "universidade", nome: "Ana" })));

test("usuarios: leitura por usuário verificado é permitida", () =>
  assertSucceeds(getDoc(doc(ctx.user(ANALISTA_EMAIL), "usuarios", ANALISTA_EMAIL))));

test("usuarios: leitura SEM auth é negada", () =>
  assertFails(getDoc(doc(ctx.unauth(), "usuarios", ANALISTA_EMAIL))));

// ---------------------------------------------------------------------------
//  SEDES — admin escreve, verificado lê
// ---------------------------------------------------------------------------
test("sedes: analista NÃO pode escrever", () =>
  assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "sedes", "s2"), { nome: "X", regiao: "Sul" })));

test("sedes: admin pode escrever", () =>
  assertSucceeds(setDoc(doc(ctx.user(ADMIN_EMAIL), "sedes", "s3"), { nome: "Y", regiao: "Sul" })));

// ---------------------------------------------------------------------------
//  SYSTEM_CONFIG — só admin lê/escreve
// ---------------------------------------------------------------------------
test("system_config: usuário comum NÃO lê", () =>
  assertFails(getDoc(doc(ctx.user(ANALISTA_EMAIL), "system_config", "c1"))));

test("system_config: admin escreve", () =>
  assertSucceeds(setDoc(doc(ctx.user(ADMIN_EMAIL), "system_config", "c1"), { vagas_seeded: true })));

// ---------------------------------------------------------------------------
//  LOGS — leitura só admin, create por editor, append-only
// ---------------------------------------------------------------------------
test("logs: leitura por não-admin é negada", () =>
  assertFails(getDoc(doc(ctx.user(ANALISTA_EMAIL), "logs", "l1"))));

test("logs: leitura por admin é permitida", () =>
  assertSucceeds(getDoc(doc(ctx.user(ADMIN_EMAIL), "logs", "l1"))));

// O "Meu dia" mostra o que a pessoa fez no sistema: ela precisa ler as
// PRÓPRIAS linhas do log — e só elas.
test("logs: pessoa lê a própria linha do log", () =>
  assertSucceeds(getDoc(doc(ctx.user(ANALISTA_EMAIL), "logs", "lDoAnalista"))));

test("logs: consulta filtrada pelo próprio e-mail é permitida", () =>
  assertSucceeds(getDocs(query(collection(ctx.user(ANALISTA_EMAIL), "logs"), where("usuario", "==", ANALISTA_EMAIL)))));

test("logs: consulta pelo e-mail de um colega é negada", () =>
  assertFails(getDocs(query(collection(ctx.user(ANALISTA_EMAIL), "logs"), where("usuario", "==", "x")))));

test("logs: consulta sem filtro (o log inteiro) continua negada para analista", () =>
  assertFails(getDocs(collection(ctx.user(ANALISTA_EMAIL), "logs"))));

test("logs: analista pode criar log válido", () =>
  assertSucceeds(setDoc(doc(ctx.user(ANALISTA_EMAIL), "logs", "l2"), { timestamp: "t", usuario: ANALISTA_EMAIL, acao: "CRIOU", modulo: "Vagas", detalhes: "d", escopo: "colegio" })));

test("logs: analista registra o download do Excel (EXPORTOU, 03/12/2026)", () =>
  assertSucceeds(setDoc(doc(ctx.user(ANALISTA_EMAIL), "logs", "lExp"), { timestamp: "t", usuario: ANALISTA_EMAIL, acao: "EXPORTOU", modulo: "Indicadores", detalhes: "Baixou o Excel", escopo: "colegio" })));

test("logs: EXPORTOU em nome de outra pessoa é negado", () =>
  assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "logs", "lExp2"), { timestamp: "t", usuario: ADMIN_EMAIL, acao: "EXPORTOU", modulo: "Indicadores", detalhes: "Baixou o Excel", escopo: "colegio" })));

// Visualizador (04/12/2026): exporta planilhas, então o download dele tem de
// ficar na auditoria — mas SÓ isso: nenhuma outra ação, nome nem unidade.
test("logs: visualizador registra o próprio download (EXPORTOU, na unidade dele)", () =>
  assertSucceeds(setDoc(doc(ctx.user(VIEWER_EMAIL), "logs", "lExpV"), { timestamp: "t", usuario: VIEWER_EMAIL, acao: "EXPORTOU", modulo: "Entrevistas", detalhes: "Baixou a planilha", escopo: "colegio" })));

test("logs: visualizador NÃO grava outra ação (CRIOU)", () =>
  assertFails(setDoc(doc(ctx.user(VIEWER_EMAIL), "logs", "lExpV2"), { timestamp: "t", usuario: VIEWER_EMAIL, acao: "CRIOU", modulo: "Vagas", detalhes: "d", escopo: "colegio" })));

test("logs: visualizador NÃO registra EXPORTOU em nome de outra pessoa", () =>
  assertFails(setDoc(doc(ctx.user(VIEWER_EMAIL), "logs", "lExpV3"), { timestamp: "t", usuario: ANALISTA_EMAIL, acao: "EXPORTOU", modulo: "Entrevistas", detalhes: "Baixou a planilha", escopo: "colegio" })));

test("logs: visualizador NÃO registra EXPORTOU na outra unidade", () =>
  assertFails(setDoc(doc(ctx.user(VIEWER_EMAIL), "logs", "lExpV4"), { timestamp: "t", usuario: VIEWER_EMAIL, acao: "EXPORTOU", modulo: "Entrevistas", detalhes: "Baixou a planilha", escopo: "universidade" })));

test("logs: visualizador NÃO grava EXPORTOU com texto enorme", () =>
  assertFails(setDoc(doc(ctx.user(VIEWER_EMAIL), "logs", "lExpV6"), { timestamp: "t", usuario: VIEWER_EMAIL, acao: "EXPORTOU", modulo: "Entrevistas", detalhes: "x".repeat(301), escopo: "colegio" })));

test("logs: visualizador NÃO grava EXPORTOU com campo a mais", () =>
  assertFails(setDoc(doc(ctx.user(VIEWER_EMAIL), "logs", "lExpV7"), { timestamp: "t", usuario: VIEWER_EMAIL, acao: "EXPORTOU", modulo: "Entrevistas", detalhes: "Baixou a planilha", escopo: "colegio", ref: { quantos: 1 } })));

test("logs: visualizador grava o EXPORTOU como o app grava (com regiao)", () =>
  assertSucceeds(setDoc(doc(ctx.user(VIEWER_EMAIL), "logs", "lExpV8"), { timestamp: "2026-12-04T13:00:00.000Z", usuario: VIEWER_EMAIL, acao: "EXPORTOU", modulo: "Entrevistas", detalhes: 'Baixou a planilha "relatorio_entrevistas_desligamento_2026-12-04.xlsx", com 12 linha(s).', regiao: "", escopo: "colegio" })));

test("logs: quem não tem cadastro NÃO registra EXPORTOU", () =>
  assertFails(setDoc(doc(ctx.user("estranho@x.com"), "logs", "lExpV5"), { timestamp: "t", usuario: "estranho@x.com", acao: "EXPORTOU", modulo: "Entrevistas", detalhes: "Baixou a planilha", escopo: "colegio" })));

test("logs: criar log com acao inválida é negado", () =>
  assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "logs", "l3"), { timestamp: "t", usuario: ANALISTA_EMAIL, acao: "DELETOU_TUDO", modulo: "Vagas", detalhes: "d", escopo: "colegio" })));

// Auditoria de 14/10/2026 (ataque 3): o log alimenta o e-mail das 18h para a
// diretoria. Sem esta trava, um analista atribuía ao colega "removeu 40 vagas".
test("logs: NÃO grava log em nome de outra pessoa (ataque 3)", () =>
  assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "logs", "lFalso"), { timestamp: "t", usuario: ADMIN_EMAIL, acao: "EXCLUIU", modulo: "Vagas", detalhes: "removeu 40 vagas", escopo: "colegio" })));

test("logs: visualizador NÃO pode criar log", () =>
  assertFails(setDoc(doc(ctx.user(VIEWER_EMAIL), "logs", "l4"), { timestamp: "t", usuario: VIEWER_EMAIL, acao: "CRIOU", modulo: "Vagas", detalhes: "d", escopo: "colegio" })));

// --- Fase 2 do isolamento (14/10/2026): o log tem unidade.
test("isolamento: coordenador do Colégio lê log do Colégio", () =>
  assertSucceeds(getDoc(doc(ctx.user(COORDENADOR_EMAIL), "logs", "l1"))));

test("isolamento: coordenador do Colégio NÃO lê log da Universidade", () =>
  assertFails(getDoc(doc(ctx.user(COORDENADOR_EMAIL), "logs", "lUni"))));

test("isolamento: coordenador da Universidade lê log da Universidade", () =>
  assertSucceeds(getDoc(doc(ctx.user(COORD_UNI_EMAIL), "logs", "lUni"))));

test("isolamento: coordenador da Universidade NÃO lê log do Colégio", () =>
  assertFails(getDoc(doc(ctx.user(COORD_UNI_EMAIL), "logs", "l1"))));

test("isolamento: log sem escopo (antes da migração) só o admin lê", async () => {
  await assertFails(getDoc(doc(ctx.user(COORDENADOR_EMAIL), "logs", "lLegado")));
  await assertSucceeds(getDoc(doc(ctx.user(ADMIN_EMAIL), "logs", "lLegado")));
});

test("isolamento: coordenador lista os logs filtrando pela própria unidade", () =>
  assertSucceeds(getDocs(query(collection(ctx.user(COORD_UNI_EMAIL), "logs"), where("escopo", "==", "universidade")))));

test("isolamento: coordenador NÃO lista o log inteiro sem filtro", () =>
  assertFails(getDocs(collection(ctx.user(COORD_UNI_EMAIL), "logs"))));

test("isolamento: log sem escopo é recusado", () =>
  assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "logs", "lSem"), { timestamp: "t", usuario: ANALISTA_EMAIL, acao: "CRIOU", modulo: "Vagas", detalhes: "d" })));

test("isolamento: analista do Colégio NÃO grava log na Universidade", () =>
  assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "logs", "lInv"), { timestamp: "t", usuario: ANALISTA_EMAIL, acao: "CRIOU", modulo: "Vagas", detalhes: "d", escopo: "universidade" })));

test("isolamento: admin grava log de qualquer unidade", () =>
  assertSucceeds(setDoc(doc(ctx.user(ADMIN_EMAIL), "logs", "lAdm"), { timestamp: "t", usuario: ADMIN_EMAIL, acao: "CRIOU", modulo: "Vagas", detalhes: "d", escopo: "universidade" })));

// --- Banco de candidatos (16/10/2026): "Nunca mais chamar" ---------------
const marca = (por, over = {}) => ({ escopo: "colegio", nome: "Bruno Reis", nomeNorm: "bruno reis", motivo: "Faltou repetidas vezes", por, em: serverTimestamp(), ...over });
const desfazer = (por, over = {}) => ({ desfeito: { por, em: serverTimestamp(), motivo: "Marcado por engano", ...over } });

test("naoChamar: analista marca na própria unidade", () =>
  assertSucceeds(setDoc(doc(ctx.user(ANALISTA_EMAIL), "naoChamar", "nc1"), marca(ANALISTA_EMAIL))));
test("naoChamar: NÃO marca em nome de outra pessoa", () =>
  assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "naoChamar", "nc2"), marca(ADMIN_EMAIL))));
test("naoChamar: NÃO marca com hora escolhida pelo cliente", () =>
  assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "naoChamar", "nc3"), marca(ANALISTA_EMAIL, { em: new Date("2020-01-01") }))));
test("naoChamar: motivo curto demais é recusado", () =>
  assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "naoChamar", "nc4"), marca(ANALISTA_EMAIL, { motivo: "." }))));
test("naoChamar: NÃO marca na outra unidade", () =>
  assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "naoChamar", "nc5"), marca(ANALISTA_EMAIL, { escopo: "universidade" }))));
test("naoChamar: NÃO nasce já desfeita, nem com campo a mais", async () => {
  await assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "naoChamar", "nc6"), { ...marca(ANALISTA_EMAIL), ...desfazer(ANALISTA_EMAIL) }));
  await assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "naoChamar", "nc7"), marca(ANALISTA_EMAIL, { cpf: "123" })));
});
test("naoChamar: telefone tem de ser só dígitos com DDD", async () => {
  await assertSucceeds(setDoc(doc(ctx.user(ANALISTA_EMAIL), "naoChamar", "nc8"), marca(ANALISTA_EMAIL, { telefone: "85999991234" })));
  await assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "naoChamar", "nc9"), marca(ANALISTA_EMAIL, { telefone: "(85) 9999" })));
});
test("naoChamar: visualizador NÃO lê nem marca", async () => {
  await assertFails(getDoc(doc(ctx.user(VIEWER_EMAIL), "naoChamar", "nc1")));
  await assertFails(setDoc(doc(ctx.user(VIEWER_EMAIL), "naoChamar", "nc10"), marca(VIEWER_EMAIL)));
});
test("naoChamar: Universidade NÃO lê a marca do Colégio", () =>
  assertFails(getDoc(doc(ctx.user("anauni@empresa.com"), "naoChamar", "nc1"))));
test("naoChamar: analista NÃO desfaz", () =>
  assertFails(updateDoc(doc(ctx.user(ANALISTA_EMAIL), "naoChamar", "nc1"), desfazer(ANALISTA_EMAIL))));
test("naoChamar: coordenador da OUTRA unidade NÃO desfaz", () =>
  assertFails(updateDoc(doc(ctx.user(COORD_UNI_EMAIL), "naoChamar", "nc1"), desfazer(COORD_UNI_EMAIL))));
test("naoChamar: coordenador desfaz só o campo desfeito, com o próprio e-mail", async () => {
  await assertFails(updateDoc(doc(ctx.user(COORDENADOR_EMAIL), "naoChamar", "nc1"), { motivo: "trocado" }));
  await assertFails(updateDoc(doc(ctx.user(COORDENADOR_EMAIL), "naoChamar", "nc1"), desfazer(ADMIN_EMAIL)));
  await assertSucceeds(updateDoc(doc(ctx.user(COORDENADOR_EMAIL), "naoChamar", "nc1"), desfazer(COORDENADOR_EMAIL)));
});
test("naoChamar: marca desfeita não se desfaz de novo (a trilha não se reescreve)", () =>
  assertFails(updateDoc(doc(ctx.user(ADMIN_EMAIL), "naoChamar", "nc1"), desfazer(ADMIN_EMAIL))));
test("naoChamar: ninguém apaga, nem o admin", () =>
  assertFails(deleteDoc(doc(ctx.user(ADMIN_EMAIL), "naoChamar", "nc8"))));
test("candidatos: telefone com DDD é aceito; lixo no telefone é recusado", async () => {
  await assertSucceeds(setDoc(doc(ctx.user(ANALISTA_EMAIL), "candidatos", "cTel"), { ...candidato, telefone: "85999991234" }));
  await assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "candidatos", "cTel2"), { ...candidato, telefone: "ligar depois" }));
});

test("logs: update/delete são sempre negados (append-only)", () =>
  assertFails(deleteDoc(doc(ctx.user(ADMIN_EMAIL), "logs", "l1"))));

// ---------------------------------------------------------------------------
//  Caminho desconhecido — negado
// ---------------------------------------------------------------------------
test("coleção desconhecida: leitura negada mesmo para admin", () =>
  assertFails(getDoc(doc(ctx.user(ADMIN_EMAIL), "qualquer_coisa", "x"))));

// ---------------------------------------------------------------------------
//  Runner
// ---------------------------------------------------------------------------
async function main() {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules },
  });
  await seed();

  let pass = 0;
  let fail = 0;
  for (const [name, fn] of cases) {
    try {
      await fn();
      console.log("  ✓ " + name);
      pass++;
    } catch (e) {
      console.error("  ✗ " + name + "\n      " + (e?.message ?? e));
      fail++;
    }
  }
  await testEnv.cleanup();
  console.log(`\n${pass} passaram, ${fail} falharam.`);
  assert.strictEqual(fail, 0, "Há regras com comportamento inesperado.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});test("requisicoes: campo de texto gigante e' recusado (anti-abuso do form publico)", () =>
  assertFails(setDoc(doc(ctx.unauth(), "requisicoes", "rGrande"), {
    cargo: "X", sede: "DT", gestorSolicitante: "Y", status: "pendente", criadaEm: "2026-01-01",
    justificativa: "a".repeat(2001)
  })));

test("requisicoes: honeypot preenchido e' recusado no servidor", () =>
  assertFails(setDoc(doc(ctx.unauth(), "requisicoes", "rBot"), {
    cargo: "X", sede: "DT", gestorSolicitante: "Y", status: "pendente", criadaEm: "2026-01-01",
    website: "http://spam"
  })));

test("requisicoes: payload com chaves demais e' recusado", () =>
  assertFails(setDoc(doc(ctx.unauth(), "requisicoes", "rMuitas"), Object.assign(
    { cargo: "X", sede: "DT", gestorSolicitante: "Y", status: "pendente", criadaEm: "2026-01-01" },
    Object.fromEntries(Array.from({length: 25}, (_, i) => ["extra"+i, "v"]))
  ))));




// --- entrevista de desligamento pelo formulario publico (/entrevista) ---
const entrevistaBase = {
  origem: "form-publico",
  escopo: "colegio",
  colaborador: "Fulano de Tal",
  funcao: "Auxiliar",
  unidade: "Dunas",
  codigo: 2608261530,
  entrevistador: "",
  dataEntrevista: "26/08/2026",
  admissao: "01/02/2024",
  desligamento: "20/08/2026",
  motivoSaida: "Outros",
  gostavaTrabalho: "Sim",
  voltaria: "Talvez",
  oqMaisGostava: "equipe",
  oqMenosGostava: "horario",
  sugestoes: "mais treino",
  notaSalario: 3,
  notaTreinamento: 4,
  notaCrescimento: 2,
  notaRelacionamentoColegas: 5,
  notaRelacionamentoChefia: 4,
  notaClimaOrg: 3,
};

test("entrevistas: form publico consegue criar", () =>
  assertSucceeds(setDoc(doc(ctx.unauth(), "entrevistas", "ePub"), entrevistaBase)));

test("entrevistas: form publico NAO consegue ler as respostas de outros", () =>
  assertFails(getDoc(doc(ctx.unauth(), "entrevistas", "ePub"))));

test("entrevistas: anonimo sem origem 'form-publico' e' recusado", () =>
  assertFails(setDoc(doc(ctx.unauth(), "entrevistas", "eSemOrigem"),
    Object.assign({}, entrevistaBase, { origem: "rh" }))));

test("entrevistas: anonimo nao pode se passar por entrevistador do RH", () =>
  assertFails(setDoc(doc(ctx.unauth(), "entrevistas", "eFake"),
    Object.assign({}, entrevistaBase, { entrevistador: "Coordenadora RH" }))));

test("entrevistas: nota fora da escala 1-5 e' recusada", () =>
  assertFails(setDoc(doc(ctx.unauth(), "entrevistas", "eNota"),
    Object.assign({}, entrevistaBase, { notaClimaOrg: 9 }))));

test("entrevistas: enum invalido em voltaria e' recusado", () =>
  assertFails(setDoc(doc(ctx.unauth(), "entrevistas", "eEnum"),
    Object.assign({}, entrevistaBase, { voltaria: "Quem sabe" }))));

test("entrevistas: texto gigante e' recusado (anti-abuso)", () =>
  assertFails(setDoc(doc(ctx.unauth(), "entrevistas", "eGrande"),
    Object.assign({}, entrevistaBase, { sugestoes: "a".repeat(2001) }))));

test("entrevistas: honeypot preenchido e' recusado no servidor", () =>
  assertFails(setDoc(doc(ctx.unauth(), "entrevistas", "eBot"),
    Object.assign({}, entrevistaBase, { website: "http://spam" }))));

test("entrevistas: anonimo NAO pode editar registro existente", () =>
  assertFails(setDoc(doc(ctx.unauth(), "entrevistas", "e1"), entrevistaBase)));

test("entrevistas: anonimo NAO pode apagar registro", () =>
  assertFails(deleteDoc(doc(ctx.unauth(), "entrevistas", "e1"))));


// --- entrevista anonima (checkbox "quero responder anonimamente") ---
// Anonima muda SO o nome: as demais perguntas continuam obrigatorias.
const entrevistaAnon = Object.assign({}, entrevistaBase, {
  anonima: true,
  colaborador: "Anônimo",
});

test("entrevistas: anonima passa sem nome, com o resto preenchido", () =>
  assertSucceeds(setDoc(doc(ctx.unauth(), "entrevistas", "eAnon"), entrevistaAnon)));

test("entrevistas: anonima com nome de verdade e' recusada", () =>
  assertFails(setDoc(doc(ctx.unauth(), "entrevistas", "eAnonNome"),
    Object.assign({}, entrevistaAnon, { colaborador: "Fulano de Tal" }))));

test("entrevistas: anonima SEM funcao e' recusada (anonimato nao dispensa o resto)", () =>
  assertFails(setDoc(doc(ctx.unauth(), "entrevistas", "eAnonSemFuncao"),
    Object.assign({}, entrevistaAnon, { funcao: "" }))));

test("entrevistas: anonima nao-booleana e' recusada", () =>
  assertFails(setDoc(doc(ctx.unauth(), "entrevistas", "eAnonStr"),
    Object.assign({}, entrevistaAnon, { anonima: "sim" }))));

// --- obrigatoriedade dos campos do formulario publico ---
test("entrevistas: identificada sem nome e' recusada", () =>
  assertFails(setDoc(doc(ctx.unauth(), "entrevistas", "eSemNome"),
    Object.assign({}, entrevistaBase, { colaborador: "" }))));

test("entrevistas: sem funcao e' recusada", () =>
  assertFails(setDoc(doc(ctx.unauth(), "entrevistas", "eSemFuncao"),
    Object.assign({}, entrevistaBase, { funcao: "" }))));

test("entrevistas: sem unidade e' recusada", () =>
  assertFails(setDoc(doc(ctx.unauth(), "entrevistas", "eSemUnidade"),
    Object.assign({}, entrevistaBase, { unidade: "" }))));

test("entrevistas: sem data de admissao e' recusada", () =>
  assertFails(setDoc(doc(ctx.unauth(), "entrevistas", "eSemAdm"),
    Object.assign({}, entrevistaBase, { admissao: "" }))));

test("entrevistas: sem data de saida e' recusada", () =>
  assertFails(setDoc(doc(ctx.unauth(), "entrevistas", "eSemDeslig"),
    Object.assign({}, entrevistaBase, { desligamento: "" }))));

test("entrevistas: sem motivo de saida e' recusada", () =>
  assertFails(setDoc(doc(ctx.unauth(), "entrevistas", "eSemMotivo"),
    Object.assign({}, entrevistaBase, { motivoSaida: "" }))));

test("entrevistas: 'gostava do trabalho' em branco e' recusada", () =>
  assertFails(setDoc(doc(ctx.unauth(), "entrevistas", "eSemGostava"),
    Object.assign({}, entrevistaBase, { gostavaTrabalho: "" }))));

test("entrevistas: 'voltaria' em branco e' recusada", () =>
  assertFails(setDoc(doc(ctx.unauth(), "entrevistas", "eSemVoltaria"),
    Object.assign({}, entrevistaBase, { voltaria: "" }))));

test("entrevistas: nota 0 (nao respondida) e' recusada", () =>
  assertFails(setDoc(doc(ctx.unauth(), "entrevistas", "eNotaZero"),
    Object.assign({}, entrevistaBase, { notaClimaOrg: 0 }))));

test("entrevistas: textos livres vazios seguem aceitos (sao os unicos opcionais)", () =>
  assertSucceeds(setDoc(doc(ctx.unauth(), "entrevistas", "eSemTextos"),
    Object.assign({}, entrevistaBase, { oqMaisGostava: "", oqMenosGostava: "", sugestoes: "" }))));

// --- selecoes (eventos de selecao importados das abas QUANTI) ---
const selecaoValida = { data: "13/01/2026", cargo: "Professor(a)", sede: "BENFICA",
  responsavel: "Diana", origem: "pedagogico", convocados: 5, compareceram: 5,
  ausentes: 0, contratados: 0, desistiram: 0, escopo: "colegio" };

test("selecoes: leitura SEM auth e' negada", () =>
  assertFails(getDoc(doc(ctx.unauth(), "selecoes", "s1"))));

test("selecoes: analista pode criar", () =>
  assertSucceeds(setDoc(doc(ctx.user(ANALISTA_EMAIL), "selecoes", "s1"), selecaoValida)));

test("selecoes: visualizador NAO pode criar", () =>
  assertFails(setDoc(doc(ctx.user(VIEWER_EMAIL), "selecoes", "s2"), selecaoValida)));

test("selecoes: usuario verificado le", () =>
  assertSucceeds(getDoc(doc(ctx.user(VIEWER_EMAIL), "selecoes", "s1"))));

test("selecoes: anonimo NAO pode criar (nao e' formulario publico)", () =>
  assertFails(setDoc(doc(ctx.unauth(), "selecoes", "s3"), selecaoValida)));

// --- atividades (o que o RH fez no dia e nao foi selecao) -------------------
const atividadeValida = { data: "22/09/2026", titulo: "Montagem dos kits do Setembro Amarelo",
  detalhe: "120 kits", responsavel: "Arlana", sede: "DIONISIO TORRES", escopo: "colegio" };

test("atividades: leitura SEM auth e' negada", () =>
  assertFails(getDoc(doc(ctx.unauth(), "atividades", "a1"))));

test("atividades: analista pode criar", () =>
  assertSucceeds(setDoc(doc(ctx.user(ANALISTA_EMAIL), "atividades", "a1"), atividadeValida)));

test("atividades: visualizador NAO pode criar", () =>
  assertFails(setDoc(doc(ctx.user(VIEWER_EMAIL), "atividades", "a2"), atividadeValida)));

test("atividades: usuario verificado le", () =>
  assertSucceeds(getDoc(doc(ctx.user(VIEWER_EMAIL), "atividades", "a1"))));

test("atividades: anonimo NAO pode criar", () =>
  assertFails(setDoc(doc(ctx.unauth(), "atividades", "a3"), atividadeValida)));

// --- diario ("Meu dia": cada pessoa grava SO o proprio) ---------------------
const diarioDe = (email, over = {}) => Object.assign(
  { email, data: "22/09/2026", contagens: { atendimentos: 6, testes: 1, t_nova: 3 }, escopo: "colegio" }, over);
const idDiario = (email) => `${email}__2026-09-22`;

test("diario: pessoa grava o proprio dia", () =>
  assertSucceeds(setDoc(doc(ctx.user(ANALISTA_EMAIL), "diario", idDiario(ANALISTA_EMAIL)), diarioDe(ANALISTA_EMAIL))));

test("diario: NAO grava o dia de um colega (email de outro no documento)", () =>
  assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "diario", idDiario(VIEWER_EMAIL)), diarioDe(VIEWER_EMAIL))));

test("diario: NAO grava no id de um colega com o proprio email dentro", () =>
  // A segunda trava: sem ela, bastava trocar o id para sobrescrever o colega.
  assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "diario", idDiario(VIEWER_EMAIL)), diarioDe(ANALISTA_EMAIL))));

test("diario: nem o admin grava o dia de outra pessoa", () =>
  assertFails(setDoc(doc(ctx.user(ADMIN_EMAIL), "diario", idDiario(ANALISTA_EMAIL)), diarioDe(ANALISTA_EMAIL))));

// As contagens viraram mapa (tarefa → quantidade) quando a lista de tarefas
// passou a ser da equipe. Regra não percorre valores de mapa: o banco trava
// formato e tamanho, e o relato ignora valor que não for número positivo.
test("diario: contagens que nao sao mapa sao recusadas", () =>
  assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "diario", idDiario(ANALISTA_EMAIL)), diarioDe(ANALISTA_EMAIL, { contagens: "6 atendimentos" }))));

test("diario: mapa de contagens gigante e' recusado", () => {
  const enorme = Object.fromEntries(Array.from({ length: 61 }, (_, i) => [`t${i}`, 1]));
  return assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "diario", idDiario(ANALISTA_EMAIL)), diarioDe(ANALISTA_EMAIL, { contagens: enorme })));
});

// --- tarefasDiario (lista da EQUIPE) -------------------------------------------
test("tarefas: analista cria tarefa nova para a equipe", () =>
  assertSucceeds(setDoc(doc(ctx.user(ANALISTA_EMAIL), "tarefasDiario", "tNova"), { nome: "Entrevistas por telefone", ordem: 5, arquivada: false })));

test("tarefas: analista NAO arquiva por atalho (criar ja arquivada)", () =>
  assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "tarefasDiario", "tArq"), { nome: "X", arquivada: true })));

test("tarefas: analista NAO mexe numa tarefa padrao", () =>
  // As padrão vivem no código; criar o id delas no banco é renomear/arquivar.
  assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "tarefasDiario", "testes"), { nome: "Outro nome" })));

test("tarefas: coordenador arquiva uma tarefa padrao", () =>
  assertSucceeds(setDoc(doc(ctx.user(COORDENADOR_EMAIL), "tarefasDiario", "testes"), { nome: "Testes psicológicos aplicados", arquivada: true })));

// Apagar: só Admin/Coordenador. As quatro padrão vivem no código e nunca se
// apagam.
test("tarefas: coordenador apaga uma tarefa criada pela equipe", async () => {
  await testEnv.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), "tarefasDiario", "tApagar"), { nome: "Reunião com X", ordem: 9, arquivada: false }));
  await assertSucceeds(deleteDoc(doc(ctx.user(COORDENADOR_EMAIL), "tarefasDiario", "tApagar")));
});

test("tarefas: analista NAO apaga tarefa", async () => {
  await testEnv.withSecurityRulesDisabled(c => setDoc(doc(c.firestore(), "tarefasDiario", "tFica"), { nome: "Y", ordem: 9, arquivada: false }));
  await assertFails(deleteDoc(doc(ctx.user(ANALISTA_EMAIL), "tarefasDiario", "tFica")));
});

test("tarefas: ninguem apaga uma das quatro padrao", () =>
  assertFails(deleteDoc(doc(ctx.user(ADMIN_EMAIL), "tarefasDiario", "atendimentos"))));

test("tarefas: analista NAO renomeia tarefa existente", () =>
  assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "tarefasDiario", "tNova"), { nome: "Renomeada", ordem: 5 })));

test("tarefas: nome vazio ou longo demais e' recusado", async () => {
  await assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "tarefasDiario", "tVazia"), { nome: "" }));
  await assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "tarefasDiario", "tLonga"), { nome: "x".repeat(61) }));
});

// Apagar tarefa já contada é permitido; o relato ignora a contagem órfã
// (testado em resumoDia.test). Aqui fica o que a regra garante sozinha.
test("tarefas: visualizador NAO apaga", () =>
  assertFails(deleteDoc(doc(ctx.user(VIEWER_EMAIL), "tarefasDiario", "tNova"))));

test("tarefas: visualizador NAO cria", () =>
  assertFails(setDoc(doc(ctx.user(VIEWER_EMAIL), "tarefasDiario", "tViewer"), { nome: "Y" })));

test("diario: data fora do formato e' recusada", () =>
  assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "diario", idDiario(ANALISTA_EMAIL)), diarioDe(ANALISTA_EMAIL, { data: "2026-09-22" }))));

test("diario: ninguem apaga (o historico alimenta o acumulado)", () =>
  assertFails(deleteDoc(doc(ctx.user(ANALISTA_EMAIL), "diario", idDiario(ANALISTA_EMAIL)))));

test("diario: anonimo NAO le", () =>
  assertFails(getDoc(doc(ctx.unauth(), "diario", idDiario(ANALISTA_EMAIL)))));

// --- usuarios: nome de exibicao (vai no assunto do e-mail diario) ------------
test("usuarios: admin grava nome de exibicao", () =>
  assertSucceeds(setDoc(doc(ctx.user(ADMIN_EMAIL), "usuarios", "novo@empresa.com"),
    { email: "novo@empresa.com", role: "Analista", sede: "DT", nome: "Arlana Gomes", unidade: "colegio" })));

test("usuarios: nome que nao e' texto e' recusado", () =>
  assertFails(setDoc(doc(ctx.user(ADMIN_EMAIL), "usuarios", "novo2@empresa.com"),
    { email: "novo2@empresa.com", role: "Analista", sede: "DT", nome: 42 })));

test("usuarios: nome acima de 120 caracteres e' recusado", () =>
  assertFails(setDoc(doc(ctx.user(ADMIN_EMAIL), "usuarios", "novo3@empresa.com"),
    { email: "novo3@empresa.com", role: "Analista", sede: "DT", nome: "x".repeat(121) })));

// --- organograma: caixas do desenho (nome + cargo = dado interno) -----------
const noOrganograma = { nome: "Ana Silva", cargo: "COORDENADOR(A)", sede: "DIONISIO TORRES", escopo: "colegio" };

test("organograma: leitura SEM auth e' negada", () =>
  assertFails(getDoc(doc(ctx.unauth(), "organograma", "o1"))));

test("organograma: analista pode criar caixa", () =>
  assertSucceeds(setDoc(doc(ctx.user(ANALISTA_EMAIL), "organograma", "o1"), noOrganograma)));

test("organograma: visualizador NAO pode criar", () =>
  assertFails(setDoc(doc(ctx.user(VIEWER_EMAIL), "organograma", "o2"), noOrganograma)));

test("organograma: usuario verificado le", () =>
  assertSucceeds(getDoc(doc(ctx.user(VIEWER_EMAIL), "organograma", "o1"))));

test("organograma: anonimo NAO pode criar (nao ha formulario publico aqui)", () =>
  assertFails(setDoc(doc(ctx.unauth(), "organograma", "o3"), noOrganograma)));

test("organograma: analista pode apagar caixa (desenho e' editavel)", () =>
  assertSucceeds(deleteDoc(doc(ctx.user(ANALISTA_EMAIL), "organograma", "o1"))));

// --- Presença em treinamento (28/10/2026, casos P do revisor de segurança) ---
const presenca = (participantes = [{ matricula: "2", nome: "Bia", sede: "DT1" }], escopo = "colegio") =>
  ({ escopo, participantes, atualizadoEm: "2026-10-28" });

test("presencas P14: analista do Colégio grava (do quadro e manual) e lê em turma do Colégio", async () => {
  await assertSucceeds(setDoc(doc(ctx.user(ANALISTA_EMAIL), "presencas", "tCol"),
    presenca([{ matricula: "2", nome: "Bia", sede: "DT1" }, { matricula: "", nome: "Fora do Quadro", sede: "", foraDoQuadro: true }])));
  await assertSucceeds(getDoc(doc(ctx.user(ANALISTA_EMAIL), "presencas", "tCol")));
});

test("presencas P1/P11: Visualizador não lê nem grava", async () => {
  await assertFails(getDoc(doc(ctx.user(VIEWER_EMAIL), "presencas", "tCol")));
  await assertFails(setDoc(doc(ctx.user(VIEWER_EMAIL), "presencas", "tCol"), presenca()));
});

test("presencas P2/P3: Colégio não lê a da Universidade nem a sem escopo; Admin lê", async () => {
  await assertFails(getDoc(doc(ctx.user(ANALISTA_EMAIL), "presencas", "daUni")));
  await assertFails(getDoc(doc(ctx.user(ANALISTA_EMAIL), "presencas", "legada")));
  await assertSucceeds(getDoc(doc(ctx.user(ADMIN_DOC_EMAIL), "presencas", "legada")));
  await assertSucceeds(getDoc(doc(ctx.user(ANA_UNI), "presencas", "daUni")));
});

test("presencas P4: não cadastrado não lê", () =>
  assertFails(getDoc(doc(ctx.user(STRANGER_EMAIL), "presencas", "tCol"))));

test("presencas P5/P6/P7: escopo de outra unidade, turma de outra unidade ou turma inexistente: nega", async () => {
  await assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "presencas", "tCol"), presenca(undefined, "universidade")));
  await assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "presencas", "daUni"), presenca()));
  await assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "presencas", "naoExiste"), presenca()));
  // Coordenador da Universidade também não grava na turma do Colégio.
  await assertFails(setDoc(doc(ctx.user(COORD_UNI_EMAIL), "presencas", "tCol"), presenca(undefined, "universidade")));
});

test("presencas P8/P9/P10: teto de 300, lista de verdade e só as chaves permitidas", async () => {
  const p = (i) => ({ matricula: String(i), nome: `P${i}`, sede: "DT1" });
  await assertSucceeds(setDoc(doc(ctx.user(ANALISTA_EMAIL), "presencas", "tCol"), presenca(Array.from({ length: 300 }, (_, i) => p(i)))));
  await assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "presencas", "tCol"), presenca(Array.from({ length: 301 }, (_, i) => p(i)))));
  await assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "presencas", "tCol"), { ...presenca(), participantes: "texto" }));
  await assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "presencas", "tCol"), { ...presenca(), participantes: {} }));
  await assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "presencas", "tCol"), { ...presenca(), obs: "x" }));
  await assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "presencas", "tCol"), { ...presenca(), qtd: 3 }));
});

test("presencas P12: mudar o escopo de uma existente para a outra unidade: nega", () =>
  assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "presencas", "tCol"), presenca(undefined, "universidade"))));

test("presencas P13: editor da unidade apaga; da outra unidade, não", async () => {
  await assertFails(deleteDoc(doc(ctx.user(ANALISTA_EMAIL), "presencas", "daUni")));
  await assertSucceeds(deleteDoc(doc(ctx.user(ANALISTA_EMAIL), "presencas", "tCol")));
});

test("presencas P15: a turma continua legível pelo Visualizador (o Realizado é dela)", () =>
  assertSucceeds(getDoc(doc(ctx.user(VIEWER_EMAIL), "treinamentos", "tCol"))));

test("presencas: turma nova — presença e Realizado no MESMO lote (o salvarPresenca do app)", async () => {
  await testEnv.withSecurityRulesDisabled(async (c) => {
    await setDoc(doc(c.firestore(), "treinamentos", "tNova"), { tema: "Integração", escopo: "colegio", infra: true, qtdRealizada: 0 });
  });
  const db = ctx.user(ANALISTA_EMAIL);
  const lote = writeBatch(db);
  lote.set(doc(db, "presencas", "tNova"), presenca());
  lote.update(doc(db, "treinamentos", "tNova"), { qtdRealizada: 1, totalHorasFormacao: 4, presencaPelaLista: true });
  await assertSucceeds(lote.commit());
});

test("presencas: ler a que ainda não existe é negado a quem não é Admin (por isso o app nem tenta)", () =>
  assertFails(getDoc(doc(ctx.user(ANALISTA_EMAIL), "presencas", "aindaNaoExiste"))));

test("presencas: Admin move a turma de unidade e realinha a presença; aí a nova unidade apaga as duas em lote", async () => {
  await testEnv.withSecurityRulesDisabled(async (c) => {
    await setDoc(doc(c.firestore(), "treinamentos", "tMove"), { tema: "NR 10", escopo: "colegio", presencaPelaLista: true });
    await setDoc(doc(c.firestore(), "presencas", "tMove"), presenca());
  });
  const admin = ctx.user(ADMIN_DOC_EMAIL);
  await assertSucceeds(updateDoc(doc(admin, "treinamentos", "tMove"), { escopo: "universidade" }));
  await assertSucceeds(updateDoc(doc(admin, "presencas", "tMove"), { escopo: "universidade" }));
  const uni = ctx.user(ANA_UNI);
  const lote = writeBatch(uni);
  lote.delete(doc(uni, "presencas", "tMove"));
  lote.delete(doc(uni, "treinamentos", "tMove"));
  await assertSucceeds(lote.commit());
});

// ---------------------------------------------------------------------------
//  REQUISIÇÕES DO ORKESTRIA (04/11/2026): o RH da unidade decide; ninguém forja
// ---------------------------------------------------------------------------
const pedidoOrk = (extra = {}) => Object.assign({
  cargo: "ASG", sede: "DT", gestorSolicitante: "Sup", status: "pendente", criadaEm: "2026-11-04",
  origem: "orkestria", origemCaso: "c1", escopo: "colegio", vagaCodigo: 2147181050, funcionarioSubstituido: "Fulano",
}, extra);
async function semearPedido(id, dados) {
  await testEnv.withSecurityRulesDisabled(async (c) => { await setDoc(doc(c.firestore(), "requisicoes", id), dados); });
}
const decisao = (extra = {}) => Object.assign({ status: "recusada", motivoRecusa: "x", decididaEm: "2026-11-04", decididaPor: COORDENADOR_EMAIL }, extra);

test("ork: formulário público NÃO forja pedido do Orkestria (origem/escopo/vagaCodigo)", async () => {
  const base = { cargo: "X", sede: "DT", gestorSolicitante: "Y", status: "pendente", criadaEm: "2026-01-01" };
  await assertSucceeds(setDoc(doc(ctx.unauth(), "requisicoes", "rOk"), base));
  for (const extra of [{ origem: "orkestria" }, { escopo: "colegio" }, { vagaCodigo: 1 }, { origemCaso: "c" }, { funcionarioSubstituido: "F" }, { observacoes: "o" }]) {
    await assertFails(setDoc(doc(ctx.unauth(), "requisicoes", "rForja"), Object.assign({}, base, extra)));
  }
});
test("ork: Coordenadora da unidade lê; da outra unidade, Visualizador, estranho e sem login não", async () => {
  await semearPedido("p1", pedidoOrk());
  await assertSucceeds(getDoc(doc(ctx.user(COORDENADOR_EMAIL), "requisicoes", "p1")));
  await assertSucceeds(getDoc(doc(ctx.user(ANALISTA_EMAIL), "requisicoes", "p1")));
  await assertSucceeds(getDoc(doc(ctx.user(ADMIN_DOC_EMAIL), "requisicoes", "p1")));
  await assertFails(getDoc(doc(ctx.user(COORD_UNI_EMAIL), "requisicoes", "p1")));
  await assertFails(getDoc(doc(ctx.user(VIEWER_EMAIL), "requisicoes", "p1")));
  await assertFails(getDoc(doc(ctx.user(STRANGER_EMAIL), "requisicoes", "p1")));
  await assertFails(getDoc(doc(ctx.unauth(), "requisicoes", "p1")));
});
test("ork: a lista filtrada pela unidade funciona; a coleção inteira, não", async () => {
  await semearPedido("p2", pedidoOrk());
  const db = ctx.user(COORDENADOR_EMAIL);
  await assertSucceeds(getDocs(query(collection(db, "requisicoes"), where("escopo", "==", "colegio"))));
  await assertFails(getDocs(collection(db, "requisicoes")));
  await assertFails(getDocs(query(collection(db, "requisicoes"), where("escopo", "==", "universidade"))));
});
test("ork: requisição do formulário (sem escopo) continua só do Administrador", async () => {
  await semearPedido("p3", { cargo: "X", sede: "DT", gestorSolicitante: "Y", status: "pendente", criadaEm: "2026-01-01" });
  await assertSucceeds(getDoc(doc(ctx.user(ADMIN_DOC_EMAIL), "requisicoes", "p3")));
  await assertFails(getDoc(doc(ctx.user(COORDENADOR_EMAIL), "requisicoes", "p3")));
  await assertFails(updateDoc(doc(ctx.user(COORDENADOR_EMAIL), "requisicoes", "p3"), decisao()));
});
test("ork: Coordenadora decide uma vez, só os campos de decisão", async () => {
  await semearPedido("p4", pedidoOrk());
  const c = () => doc(ctx.user(COORDENADOR_EMAIL), "requisicoes", "p4");
  await assertFails(updateDoc(c(), decisao({ vagaCodigo: 1 })));
  await assertFails(updateDoc(c(), decisao({ escopo: "universidade" })));
  await assertFails(updateDoc(c(), decisao({ cargo: "Outro" })));
  await assertFails(updateDoc(c(), { status: "pendente", decididaPor: "a" }));
  await assertFails(updateDoc(c(), { status: "qualquer" }));
  await assertFails(deleteDoc(c()));
  await assertSucceeds(updateDoc(c(), decisao()));
  await assertFails(updateDoc(c(), decisao({ status: "aceita" }))); // já decidida
});
test("ork: outra unidade e Visualizador não decidem", async () => {
  await semearPedido("p5", pedidoOrk());
  await assertFails(updateDoc(doc(ctx.user(COORD_UNI_EMAIL), "requisicoes", "p5"), decisao({ decididaPor: COORD_UNI_EMAIL })));
  await assertFails(updateDoc(doc(ctx.user(VIEWER_EMAIL), "requisicoes", "p5"), decisao({ decididaPor: VIEWER_EMAIL })));
});
test("ork: aceitar = vaga + decisão no mesmo lote, pela Coordenadora da unidade", async () => {
  await semearPedido("p6", pedidoOrk());
  const db = ctx.user(COORDENADOR_EMAIL);
  const lote = writeBatch(db);
  lote.set(doc(db, "vagas", "p6"), { vaga: "ASG", sede: "DT", status: "ABERTA", codigo: 2147181050, origem: "orkestria", escopo: "colegio" });
  lote.update(doc(db, "requisicoes", "p6"), { status: "aceita", decididaEm: "x", decididaPor: COORDENADOR_EMAIL, vagaId: "p6" });
  await assertSucceeds(lote.commit());
});

// Casos da revisão de segurança de 04/11/2026 (veredito BLOQUEIA).
test("ork: anônimo não reserva o id de um caso real (o pedido sumiria sem aviso)", async () => {
  const base = { cargo: "X", sede: "DT", gestorSolicitante: "Y", status: "pendente", criadaEm: "2026-01-01" };
  await assertFails(setDoc(doc(ctx.unauth(), "requisicoes", "orkestria_f123"), base));
  await assertFails(setDoc(doc(ctx.unauth(), "requisicoes", "chromos_m77"), base));
  await assertFails(setDoc(doc(ctx.user(COORDENADOR_EMAIL), "requisicoes", "orkestria_f124"), base));
  await assertSucceeds(setDoc(doc(ctx.unauth(), "requisicoes", "AbC123idAutomatico"), base));
});
test("ork: a decisão leva o e-mail de quem está logado, não o que veio escrito", async () => {
  await semearPedido("p7", pedidoOrk());
  const c = doc(ctx.user(COORDENADOR_EMAIL), "requisicoes", "p7");
  await assertFails(updateDoc(c, decisao({ decididaPor: ADMIN_EMAIL })));
  await assertFails(updateDoc(c, { status: "recusada", motivoRecusa: "x", decididaEm: "2026-11-04" }));
  await assertSucceeds(updateDoc(c, decisao()));
});
test("ork: 'aceita' sem criar a vaga, ou apontando outra vaga, é negado", async () => {
  await semearPedido("p8", pedidoOrk());
  await testEnv.withSecurityRulesDisabled(async (x) => { await setDoc(doc(x.firestore(), "vagas", "outra"), { vaga: "A", escopo: "universidade", status: "ABERTA" }); });
  const c = doc(ctx.user(COORDENADOR_EMAIL), "requisicoes", "p8");
  const aceita = (extra) => Object.assign({ status: "aceita", decididaEm: "x", decididaPor: COORDENADOR_EMAIL, vagaId: "p8" }, extra);
  await assertFails(updateDoc(c, aceita({})));
  await assertFails(updateDoc(c, aceita({ vagaId: "outra" })));
  await assertFails(updateDoc(c, decisao({ vagaId: "outra" }))); // recusada não aponta vaga
});
test("ork: motivo gigante é negado", async () => {
  await semearPedido("p9", pedidoOrk());
  await assertFails(updateDoc(doc(ctx.user(COORDENADOR_EMAIL), "requisicoes", "p9"), decisao({ motivoRecusa: "a".repeat(2001) })));
});
test("ork: nem o Admin reaceita pedido já decidido (zerava a vaga em andamento)", async () => {
  await semearPedido("p10", pedidoOrk({ status: "aceita", vagaId: "p10" }));
  const db = ctx.user(ADMIN_DOC_EMAIL);
  await testEnv.withSecurityRulesDisabled(async (x) => { await setDoc(doc(x.firestore(), "vagas", "p10"), { vaga: "ASG", escopo: "colegio", status: "ABERTA", etapa: "Entrevista", origem: "orkestria" }); });
  const lote = writeBatch(db);
  lote.set(doc(db, "vagas", "p10"), { vaga: "ASG", escopo: "colegio", status: "ABERTA", etapa: "Triagem", origem: "orkestria" });
  lote.update(doc(db, "requisicoes", "p10"), { status: "aceita", decididaEm: "x", decididaPor: ADMIN_DOC_EMAIL, vagaId: "p10" });
  await assertFails(lote.commit());
  await assertFails(updateDoc(doc(db, "requisicoes", "p10"), { cargo: "Outro" }));
});
test("ork: Admin decide pedido de qualquer unidade, e segue livre no formulário público", async () => {
  await semearPedido("p11", pedidoOrk({ escopo: "universidade" }));
  await assertSucceeds(updateDoc(doc(ctx.user(ADMIN_DOC_EMAIL), "requisicoes", "p11"), decisao({ decididaPor: ADMIN_DOC_EMAIL })));
  await semearPedido("p12", { cargo: "X", sede: "DT", gestorSolicitante: "Y", status: "pendente", criadaEm: "2026-01-01" });
  await assertSucceeds(updateDoc(doc(ctx.user(ADMIN_DOC_EMAIL), "requisicoes", "p12"), { status: "recusada", motivoRecusa: "x", decididaEm: "y", decididaPor: "qualquer" }));
});
test("ork: cadastro com unidade vazia não lê requisição sem escopo", async () => {
  const email = "vazia@empresa.com";
  await testEnv.withSecurityRulesDisabled(async (x) => {
    await setDoc(doc(x.firestore(), "usuarios", email), { email, role: "Coordenador", sede: "DT", unidade: "" });
  });
  await semearPedido("p13", { cargo: "X", sede: "DT", gestorSolicitante: "Y", status: "pendente", criadaEm: "2026-01-01" });
  await assertFails(getDoc(doc(ctx.user(email), "requisicoes", "p13")));
});

// ---------------------------------------------------------------------------
//  USO (registro de uso, 18/11/2026): só o próprio grava, só Admin lê,
//  ninguém altera. Casos de ataque do `seguranca`, antes da implementação.
// ---------------------------------------------------------------------------
const DIA = 86400000;
const loteUso = (email, over = {}) => Object.assign({
  email, sessao: "s_abc123", de: Date.now() - 60000, ate: Date.now(),
  criadoEm: serverTimestamp(), expiraEm: Timestamp.fromMillis(Date.now() + 90 * DIA),
  escopo: "colegio", versao: "index-abc.js",
  eventos: [{ t: Date.now(), k: "tela", r: "#/vagas" }],
  leituras: [{ q: "vagas?escopo==colegio", a: 1, s: 1, d: 120, g: 0, gd: 0 }],
}, over);
async function semearUso(id, dados) {
  await testEnv.withSecurityRulesDisabled(async (c) => { await setDoc(doc(c.firestore(), "uso", id), dados); });
}
const usoSemeado = () => ({ ...loteUso(ANALISTA_EMAIL), criadoEm: Timestamp.now() });

// --- passa ---
test("uso: analista grava o próprio lote", () =>
  assertSucceeds(setDoc(doc(ctx.user(ANALISTA_EMAIL), "uso", "uOk"), loteUso(ANALISTA_EMAIL))));
test("uso: visualizador também grava (o registro é de todos os papéis)", () =>
  assertSucceeds(setDoc(doc(ctx.user(VIEWER_EMAIL), "uso", "uVis"), loteUso(VIEWER_EMAIL))));
test("uso: coordenador da Universidade grava com a unidade dele; 0 e 400 eventos passam", async () => {
  await assertSucceeds(setDoc(doc(ctx.user(COORD_UNI_EMAIL), "uso", "uUni"), loteUso(COORD_UNI_EMAIL, { escopo: "universidade", eventos: [] })));
  await assertSucceeds(setDoc(doc(ctx.user(ANALISTA_EMAIL), "uso", "u400"), loteUso(ANALISTA_EMAIL, { eventos: Array.from({ length: 400 }, (_, i) => ({ t: i, k: "clique" })) })));
});
test("uso: Admin grava sem unidade (lê as duas)", () =>
  assertSucceeds(setDoc(doc(ctx.user(ADMIN_DOC_EMAIL), "uso", "uAdm"), loteUso(ADMIN_DOC_EMAIL, { escopo: null }))));
test("uso: Admin lê um lote e lista por data", async () => {
  await semearUso("uLido", usoSemeado());
  await assertSucceeds(getDoc(doc(ctx.user(ADMIN_EMAIL), "uso", "uLido")));
  await assertSucceeds(getDocs(query(collection(ctx.user(ADMIN_EMAIL), "uso"), where("de", ">=", 0))));
});

// --- bloqueia: identidade e unidade ---
test("uso: NÃO grava em nome de outra pessoa", () =>
  assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "uso", "uFalso"), loteUso(ADMIN_EMAIL))));
test("uso: e-mail em maiúsculas é recusado", () =>
  assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "uso", "uCaixa"), loteUso(ANALISTA_EMAIL.toUpperCase()))));
test("uso: quem não é Admin não grava na outra unidade nem sem unidade", async () => {
  await assertFails(setDoc(doc(ctx.user(COORD_UNI_EMAIL), "uso", "uOutra"), loteUso(COORD_UNI_EMAIL, { escopo: "colegio" })));
  await assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "uso", "uNulo"), loteUso(ANALISTA_EMAIL, { escopo: null })));
});
test("uso: conta Google verificada SEM cadastro não grava", () =>
  assertFails(setDoc(doc(ctx.user(STRANGER_EMAIL), "uso", "uEstr"), loteUso(STRANGER_EMAIL))));
test("uso: e-mail não verificado não grava (nem com cadastro)", () =>
  assertFails(setDoc(doc(ctx.unverified(ANALISTA_EMAIL), "uso", "uNv"), loteUso(ANALISTA_EMAIL))));
test("uso: sem login não grava nem lê", async () => {
  await semearUso("uAnon", usoSemeado());
  await assertFails(setDoc(doc(ctx.unauth(), "uso", "uAnon2"), loteUso("x@empresa.com")));
  await assertFails(getDoc(doc(ctx.unauth(), "uso", "uAnon")));
});

// --- bloqueia: leitura por quem não é Admin ---
test("uso: Coordenador (das duas unidades) não lê nem lista", async () => {
  await semearUso("uC", usoSemeado());
  await assertFails(getDoc(doc(ctx.user(COORDENADOR_EMAIL), "uso", "uC")));
  await assertFails(getDoc(doc(ctx.user(COORD_UNI_EMAIL), "uso", "uC")));
  await assertFails(getDocs(query(collection(ctx.user(COORD_UNI_EMAIL), "uso"), where("escopo", "==", "universidade"))));
});
test("uso: Analista não lê nem o PRÓPRIO lote", async () => {
  await semearUso("uProprio", usoSemeado());
  await assertFails(getDoc(doc(ctx.user(ANALISTA_EMAIL), "uso", "uProprio")));
  await assertFails(getDocs(query(collection(ctx.user(ANALISTA_EMAIL), "uso"), where("email", "==", ANALISTA_EMAIL))));
});
test("uso: Admin com e-mail não verificado não lê", async () => {
  await semearUso("uNvAdm", usoSemeado());
  await assertFails(getDoc(doc(ctx.unverified(ADMIN_EMAIL), "uso", "uNvAdm")));
});

// --- bloqueia: imutável ---
test("uso: autor não altera, não regrava por cima e não apaga", async () => {
  await semearUso("uImut", usoSemeado());
  const db = ctx.user(ANALISTA_EMAIL);
  await assertFails(updateDoc(doc(db, "uso", "uImut"), { eventos: [] }));
  await assertFails(setDoc(doc(db, "uso", "uImut"), loteUso(ANALISTA_EMAIL)));
  await assertFails(deleteDoc(doc(db, "uso", "uImut")));
});
test("uso: nem o Admin altera ou apaga", async () => {
  await semearUso("uImutAdm", usoSemeado());
  await assertFails(updateDoc(doc(ctx.user(ADMIN_EMAIL), "uso", "uImutAdm"), { expiraEm: Timestamp.fromMillis(Date.now() + 3650 * DIA) }));
  await assertFails(deleteDoc(doc(ctx.user(ADMIN_EMAIL), "uso", "uImutAdm")));
});

// --- bloqueia: furar o TTL / forjar data ---
test("uso: expiraEm daqui a 10 anos é recusado", () =>
  assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "uso", "uTtl10a"), loteUso(ANALISTA_EMAIL, { expiraEm: Timestamp.fromMillis(Date.now() + 3650 * DIA) }))));
test("uso: expiraEm como número (o TTL ignora) é recusado", () =>
  assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "uso", "uTtlNum"), loteUso(ANALISTA_EMAIL, { expiraEm: Date.now() + 90 * DIA }))));
test("uso: expiraEm ausente, nulo ou de 1 dia é recusado", async () => {
  const { expiraEm, ...semTtl } = loteUso(ANALISTA_EMAIL);
  await assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "uso", "uTtlA"), semTtl));
  await assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "uso", "uTtlN"), loteUso(ANALISTA_EMAIL, { expiraEm: null })));
  await assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "uso", "uTtl1"), loteUso(ANALISTA_EMAIL, { expiraEm: Timestamp.fromMillis(Date.now() + DIA) })));
});
test("uso: criadoEm forjado pelo cliente é recusado", () =>
  assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "uso", "uCriado"), loteUso(ANALISTA_EMAIL, { criadoEm: Timestamp.fromMillis(0) }))));

// --- bloqueia: tamanho, tipo e chaves ---
test("uso: 401 eventos é recusado", () =>
  assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "uso", "u401"), loteUso(ANALISTA_EMAIL, { eventos: Array.from({ length: 401 }, (_, i) => ({ t: i, k: "clique" })) }))));
test("uso: 101 consultas em leituras é recusado", () =>
  assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "uso", "uLeit"), loteUso(ANALISTA_EMAIL, { leituras: Array.from({ length: 101 }, (_, i) => ({ q: "c" + i })) }))));
test("uso: campo extra de texto livre é recusado", () =>
  assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "uso", "uExtra"), loteUso(ANALISTA_EMAIL, { texto: "o que a pessoa digitou" }))));
test("uso: tipos errados são recusados (eventos string, leituras mapa, de string, de > ate, lote de 2 dias)", async () => {
  const db = ctx.user(ANALISTA_EMAIL);
  for (const [id, over] of [["uT1", { eventos: "x" }], ["uT2", { leituras: { a: 1 } }], ["uT3", { de: "ontem" }], ["uT4", { de: Date.now() + 1, ate: Date.now() - 1 }], ["uT5", { ate: Date.now() + 2 * DIA }]]) {
    await assertFails(setDoc(doc(db, "uso", id), loteUso(ANALISTA_EMAIL, over)));
  }
});
test("uso: sessao/versao fora do padrão e escopo inventado são recusados", async () => {
  const db = ctx.user(ANALISTA_EMAIL);
  for (const [id, over] of [["uS1", { sessao: "a".repeat(41) }], ["uS2", { sessao: "../x" }], ["uS3", { sessao: "" }], ["uS4", { versao: "v".repeat(41) }], ["uS5", { escopo: "reitoria" }], ["uS6", { escopo: "Universidade" }]]) {
    await assertFails(setDoc(doc(db, "uso", id), loteUso(ANALISTA_EMAIL, over)));
  }
});
test("uso: id de documento fora do padrão é recusado", () =>
  assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), "uso", "lote.com.ponto"), loteUso(ANALISTA_EMAIL))));
test("uso: lote com data forjada (amanhã ou de 10 dias atrás) é recusado", async () => {
  const db = ctx.user(ANALISTA_EMAIL);
  await assertFails(setDoc(doc(db, "uso", "uFut"), loteUso(ANALISTA_EMAIL, { de: Date.now() + DIA, ate: Date.now() + DIA + 1000 })));
  await assertFails(setDoc(doc(db, "uso", "uPas"), loteUso(ANALISTA_EMAIL, { de: Date.now() - 10 * DIA, ate: Date.now() - 10 * DIA + 1000 })));
});

// ---------------------------------------------------------------------------
//  RELATO ACUMULADO (07/12/2026) — casos de ataque do agente seguranca
// ---------------------------------------------------------------------------
// seed (dentro de seed(), com as regras desligadas):
async function seedRelato(db) {
  const rel = (escopo, mes) => ({ escopo, mes, versaoRegra: 1, seladoAte: `${mes}-06`, geradoEm: Timestamp.now(),
    dias: { "05": { "pessoa@empresa.com": [1, 0, 2, 0, 1, 0] } } });
  await setDoc(doc(db, "relatoAcumulado", "colegio_2026-12"), rel("colegio", "2026-12"));
  await setDoc(doc(db, "relatoAcumulado", "universidade_2026-12"), rel("universidade", "2026-12"));
  // Defeito do servidor: id diz uma unidade, o campo diz outra. Regra exige as duas.
  await setDoc(doc(db, "relatoAcumulado", "colegio_2026-11"), rel("universidade", "2026-11"));
  // Sem escopo (não deve existir; se existir, só o Admin).
  await setDoc(doc(db, "relatoAcumulado", "colegio_2026-10"), { mes: "2026-10", dias: {} });
}
const RA = "relatoAcumulado";
const relatoValido = { escopo: "colegio", mes: "2026-12", versaoRegra: 1, seladoAte: "2026-12-06", geradoEm: Timestamp.now(), dias: {} };

// --- tem que passar ---
test("relatoAcumulado: Admin lê o da Universidade e o do Colégio por id", async () => {
  await assertSucceeds(getDoc(doc(ctx.user(ADMIN_EMAIL), RA, "colegio_2026-12")));
  await assertSucceeds(getDoc(doc(ctx.user(ADMIN_EMAIL), RA, "universidade_2026-12")));
});
test("relatoAcumulado: Coordenador sem `unidade` (= Colégio) lê colegio_AAAA-MM", () =>
  assertSucceeds(getDoc(doc(ctx.user(COORDENADOR_EMAIL), RA, "colegio_2026-12"))));
test("relatoAcumulado: Coordenador da Universidade lê universidade_AAAA-MM", () =>
  assertSucceeds(getDoc(doc(ctx.user(COORD_UNI_EMAIL), RA, "universidade_2026-12"))));
test("relatoAcumulado: mês ainda não gerado (doc inexistente) da própria unidade NÃO dá permission-denied", async () => {
  const s = await assertSucceeds(getDoc(doc(ctx.user(COORDENADOR_EMAIL), RA, "colegio_2027-01")));
  if (s.exists()) throw new Error("não devia existir");
});
test("relatoAcumulado: Admin lê o doc legado sem escopo", () =>
  assertSucceeds(getDoc(doc(ctx.user(ADMIN_EMAIL), RA, "colegio_2026-10"))));

// --- tem que bloquear: leitura ---
test("relatoAcumulado: Analista NÃO lê (nem o da própria unidade)", () =>
  assertFails(getDoc(doc(ctx.user(ANALISTA_EMAIL), RA, "colegio_2026-12"))));
test("relatoAcumulado: Visualizador NÃO lê", () =>
  assertFails(getDoc(doc(ctx.user(VIEWER_EMAIL), RA, "colegio_2026-12"))));
test("relatoAcumulado: conta Google verificada sem cadastro NÃO lê", () =>
  assertFails(getDoc(doc(ctx.user(STRANGER_EMAIL), RA, "colegio_2026-12"))));
test("relatoAcumulado: sem login NÃO lê", () =>
  assertFails(getDoc(doc(ctx.unauth(), RA, "colegio_2026-12"))));
test("relatoAcumulado: Admin com e-mail NÃO verificado NÃO lê", () =>
  assertFails(getDoc(doc(ctx.unverified(ADMIN_EMAIL), RA, "colegio_2026-12"))));
test("relatoAcumulado: Coordenador do Colégio NÃO lê o da Universidade (nem inexistente)", async () => {
  await assertFails(getDoc(doc(ctx.user(COORDENADOR_EMAIL), RA, "universidade_2026-12")));
  await assertFails(getDoc(doc(ctx.user(COORDENADOR_EMAIL), RA, "universidade_2027-01")));
});
test("relatoAcumulado: Coordenador da Universidade NÃO lê o do Colégio", () =>
  assertFails(getDoc(doc(ctx.user(COORD_UNI_EMAIL), RA, "colegio_2026-12"))));
test("relatoAcumulado: id e campo divergentes (defeito do servidor) — nenhum Coordenador lê", async () => {
  await assertFails(getDoc(doc(ctx.user(COORDENADOR_EMAIL), RA, "colegio_2026-11")));
  await assertFails(getDoc(doc(ctx.user(COORD_UNI_EMAIL), RA, "colegio_2026-11")));
});
test("relatoAcumulado: doc sem escopo — Coordenador NÃO lê", () =>
  assertFails(getDoc(doc(ctx.user(COORDENADOR_EMAIL), RA, "colegio_2026-10"))));
test("relatoAcumulado: variantes de id (maiúscula, sem _, prefixo parecido) NÃO passam", async () => {
  const db = ctx.user(COORDENADOR_EMAIL);
  for (const id of ["colegio_2026-13", "colegio_2026-12x", "colegio_x", "Colegio_2026-12", "colegio", "colegiox_2026-12", "universidade_colegio_2026-12", "_colegio_2026-12"])
    await assertFails(getDoc(doc(db, RA, id)));
});

// --- tem que bloquear: consulta (a tela lê por id) ---
test("relatoAcumulado: Coordenador NÃO lista a coleção inteira", () =>
  assertFails(getDocs(collection(ctx.user(COORDENADOR_EMAIL), RA))));
test("relatoAcumulado: Coordenador NÃO lista nem filtrando pela própria unidade (só get por id)", () =>
  assertFails(getDocs(query(collection(ctx.user(COORDENADOR_EMAIL), RA), where("escopo", "==", "colegio")))));
test("relatoAcumulado: Analista NÃO lista", () =>
  assertFails(getDocs(collection(ctx.user(ANALISTA_EMAIL), RA))));

// --- tem que bloquear: escrita (só a conta de serviço, que não passa pelas Rules) ---
test("relatoAcumulado: Admin NÃO cria, NÃO altera, NÃO apaga", async () => {
  const db = ctx.user(ADMIN_EMAIL);
  await assertFails(setDoc(doc(db, RA, "colegio_2026-09"), { ...relatoValido, mes: "2026-09" }));
  await assertFails(setDoc(doc(db, RA, "colegio_2026-12"), relatoValido));
  await assertFails(updateDoc(doc(db, RA, "colegio_2026-12"), { "dias.05": {} }));
  await assertFails(deleteDoc(doc(db, RA, "colegio_2026-12")));
});
test("relatoAcumulado: Coordenador NÃO grava na própria unidade (inflar a equipe)", async () => {
  const db = ctx.user(COORDENADOR_EMAIL);
  await assertFails(updateDoc(doc(db, RA, "colegio_2026-12"), { seladoAte: "2026-12-31" }));
  await assertFails(setDoc(doc(db, RA, "colegio_2027-01"), { ...relatoValido, mes: "2027-01" }));
  await assertFails(deleteDoc(doc(db, RA, "colegio_2026-12")));
});
test("relatoAcumulado: Analista NÃO grava os próprios números", () =>
  assertFails(setDoc(doc(ctx.user(ANALISTA_EMAIL), RA, "colegio_2026-12"), relatoValido)));
test("relatoAcumulado: sem login NÃO grava", () =>
  assertFails(setDoc(doc(ctx.unauth(), RA, "colegio_2026-12"), relatoValido)));
