/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef } from 'react';
import { 
  db, 
  isFirebaseEnabled, 
  collection, 
  onSnapshot,
  getDoc,
  query,
  where,
  addDoc,
  deleteDoc,
  doc,
  handleFirestoreError,
  OperationType,
  setDoc,
  updateDoc
} from '../lib/firebase';
import { situacaoDaLeitura, type SituacaoCadastro } from '../lib/acessoLogin';

const USERS_LOCAL_KEY = 'ats_users_fallback';
const SEDES_LOCAL_KEY = 'ats_sedes_fallback';
const REGIOES_LOCAL_KEY = 'ats_regioes_fallback';
const CARGOS_LOCAL_KEY = 'ats_cargos_fallback';
const SETORES_LOCAL_KEY = 'ats_setores_fallback';

export type UserRole = 'Administrador' | 'Coordenador' | 'Analista' | 'Visualizador';

export interface Usuario {
  id: string; // email or unique id
  email: string;
  /**
   * Nome de exibição. É o que vai no assunto do e-mail diário de cada
   * funcionário — o log de auditoria só guarda o e-mail, e "napa14@…" no
   * assunto não diz aos diretores de quem é aquele resumo.
   */
  nome?: string;
  role: UserRole;
  sede?: string;
  unidade?: 'colegio' | 'universidade'; // denormalizada da região da sede (usada pelas rules p/ escopar o Coordenador)
}

export interface Sede {
  id: string;
  nome: string;
  regiao: string;
  sigla?: string;
}

export interface Regiao {
  id: string;
  nome: string;
}

export interface Cargo {
  id: string;
  nome: string;
}

export interface Setor {
  id: string;
  nome: string;
}

/**
 * Unidade gravada no cadastro do usuário — é o que as Firestore Rules usam para
 * escopar o Coordenador. Com sede, vem da região da sede. SEM sede (o
 * Visualizador é gravado sem): mantém a que o cadastro já tinha, ou a de quem
 * está cadastrando.
 * ⚠️ Antes, sem sede virava sempre 'colegio' — e, com a regra de 14/10/2026,
 * o Coordenador da Universidade não conseguia mais cadastrar Visualizador.
 */
export function unidadeDoCadastro(p: {
  sede?: string;
  sedes: Sede[];
  existente?: Pick<Usuario, 'unidade'>;
  ator?: Pick<Usuario, 'unidade'>;
}): 'colegio' | 'universidade' {
  const alvo = String(p.sede || '').trim().toLowerCase();
  if (!alvo) return p.existente?.unidade || p.ator?.unidade || 'colegio';
  const s = p.sedes.find(x => (x.nome || '').toLowerCase() === alvo);
  return (s?.regiao || '').toLowerCase() === 'universidade' ? 'universidade' : 'colegio';
}

export function useMetadata(currentUser: any) {
  const hasSeededSetores = useRef(false);
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [sedes, setSedes] = useState<Sede[]>([]);
  const [regioes, setRegioes] = useState<Regiao[]>([]);
  const [cargos, setCargos] = useState<Cargo[]>([]);
  const [setores, setSetores] = useState<Setor[]>([]);
  const [loading, setLoading] = useState(true);
  const [cadastro, setCadastro] = useState<SituacaoCadastro>('carregando');
  const [usingFirebase, setUsingFirebase] = useState(isFirebaseEnabled);

  // Simulative/Computed Role and overrides for easy Sandbox testing
  const [selectedRole, setSelectedRole] = useState<UserRole>(() => {
    const saved = localStorage.getItem('ats_simulated_role');
    if (saved === 'Administrador' || saved === 'Analista' || saved === 'Visualizador') {
      return saved as UserRole;
    }
    return 'Administrador'; // Default is Administrador so creators see all features out-of-the-box!
  });

  const [isAuthorized, setIsAuthorized] = useState<boolean>(true);

  const [selectedSede, setSelectedSede] = useState<string>(() => {
    const saved = localStorage.getItem('ats_simulated_sede');
    return saved || 'DT';
  });

  const changeSelectedRole = (role: UserRole) => {
    setSelectedRole(role);
    localStorage.setItem('ats_simulated_role', role);
  };

  const changeSelectedSede = (sede: string) => {
    setSelectedSede(sede);
    localStorage.setItem('ats_simulated_sede', sede);
    
    // Also update simulated user saved in local storage if exists
    const savedMock = localStorage.getItem('ats_simulated_user');
    if (savedMock) {
      try {
        const parsed = JSON.parse(savedMock);
        parsed.sede = sede;
        localStorage.setItem('ats_simulated_user', JSON.stringify(parsed));
      } catch (e) {}
    }
  };

  const userRole = selectedRole;
  const isAdmin = selectedRole === 'Administrador';
  const isViewer = selectedRole === 'Visualizador';

  // Initial defaults
  const defaultRegioes: Regiao[] = [
    { id: 'reg_1', nome: 'Sudeste' },
    { id: 'reg_2', nome: 'Sul' },
    { id: 'reg_3', nome: 'Nordeste' },
    { id: 'reg_4', nome: 'Centro-Oeste' }
  ];

  const defaultSedes: Sede[] = [
    { id: 'sede_1', nome: 'DT', regiao: 'Sudeste', sigla: 'DT' },
    { id: 'sede_2', nome: 'Construtora', regiao: 'Sudeste', sigla: 'CON' },
    { id: 'sede_3', nome: 'BENFICA', regiao: 'Sul', sigla: 'BEN' },
    { id: 'sede_4', nome: 'BS', regiao: 'Nordeste', sigla: 'BS' },
    { id: 'sede_5', nome: 'SUL', regiao: 'Sul', sigla: 'SUL' },
    { id: 'sede_6', nome: 'Sul 2', regiao: 'Sul', sigla: 'SL2' },
    { id: 'sede_7', nome: 'Sul 3', regiao: 'Sul', sigla: 'SL3' },
    { id: 'sede_8', nome: 'PQL 1', regiao: 'Sudeste', sigla: 'PQ1' },
    { id: 'sede_9', nome: 'PQL 2', regiao: 'Sudeste', sigla: 'PQ2' },
    { id: 'sede_10', nome: 'PQL 3', regiao: 'Sudeste', sigla: 'PQ3' },
    { id: 'sede_11', nome: 'SP', regiao: 'Sudeste', sigla: 'SP' },
    { id: 'sede_12', nome: 'OFICINA', regiao: 'Sudeste', sigla: 'OFI' },
    { id: 'sede_13', nome: 'EQUIPE D.VALERIA', regiao: 'Sudeste', sigla: 'EDV' }
  ];

  const defaultCargos: Cargo[] = [
    { id: 'cargo_1', nome: 'Auxiliar Administrativo' },
    { id: 'cargo_2', nome: 'Analista de Sistemas' },
    { id: 'cargo_3', nome: 'Analista de RH' },
    { id: 'cargo_4', nome: 'Gerente' },
    { id: 'cargo_5', nome: 'Supervisor' },
    { id: 'cargo_6', nome: 'Recrutador' },
    { id: 'cargo_7', nome: 'Auxiliar de Serviços Gerais' },
    { id: 'cargo_8', nome: 'Oficial de Manutenção' }
  ];

  const defaultSetores: Setor[] = [
    { id: 'setor_1', nome: 'Almoxarifado' },
    { id: 'setor_2', nome: 'Almoxarifado geral' },
    { id: 'setor_3', nome: 'Atendimento' },
    { id: 'setor_4', nome: 'Cantina' },
    { id: 'setor_5', nome: 'Compras' },
    { id: 'setor_6', nome: 'Comunicação Digital' },
    { id: 'setor_7', nome: 'Construtora' },
    { id: 'setor_8', nome: 'Coordenação' },
    { id: 'setor_9', nome: 'CPA' },
    { id: 'setor_10', nome: 'D. Valéria' },
    { id: 'setor_11', nome: 'Idiomas DT' },
    { id: 'setor_12', nome: 'Infra' },
    { id: 'setor_13', nome: 'Infraestrutura' },
    { id: 'setor_14', nome: 'Jurídico' },
    { id: 'setor_15', nome: 'Livros escolares' },
    { id: 'setor_16', nome: 'Lojinha' },
    { id: 'setor_17', nome: 'Marketing' },
    { id: 'setor_18', nome: 'Metalurgica' },
    { id: 'setor_19', nome: 'MKT' },
    { id: 'setor_20', nome: 'Pedagógico' },
    { id: 'setor_21', nome: 'Redes' },
    { id: 'setor_22', nome: 'Secretaria' },
    { id: 'setor_23', nome: 'Som' },
    { id: 'setor_24', nome: 'TI' }
  ];

  const defaultUsuarios: Usuario[] = [
    { id: 'user_1', email: 'guizen2006@gmail.com', role: 'Administrador', sede: 'DT' },
    { id: 'user_2', email: 'recrutamento@empresa.com', role: 'Analista', sede: 'BENFICA' },
    { id: 'user_3', email: 'visualizador@empresa.com', role: 'Visualizador', sede: '' }
  ];

  useEffect(() => {
    if (isFirebaseEnabled && db && currentUser) {
      setLoading(true);

      // 1. Usuarios Realtime Sync
      //
      // ⚠️ A regra só entrega a lista inteira ao Administrador; os demais leem
      // o próprio cadastro e os da própria unidade (auditoria de 14/10/2026).
      // Por isso lê primeiro o PRÓPRIO cadastro e, sabendo o papel e a
      // unidade, assina a lista certa — sem filtro, a leitura seria negada.
      let unsubUsuarios = () => {};
      let vivo = true;
      const semPermissao = (error: any) => {
        // Usuário autenticado mas sem permissão (ex.: conta não provisionada):
        // libera o loading para o app decidir (tela de "não autorizado").
        console.warn("Permissão de leitura negada para usuários:", error);
        setLoading(false);
      };
      setCadastro('carregando');
      getDoc(doc(db, 'usuarios', String(currentUser.email || '').toLowerCase()))
        .then((snap: any) => {
          if (!vivo) return;
          setCadastro(situacaoDaLeitura({ existe: snap.exists() }));
          if (!snap.exists()) { setUsuarios([]); setLoading(false); return; }
          const eu = snap.data();
          const alvo = eu.role === 'Administrador'
            ? collection(db, 'usuarios')
            : query(collection(db, 'usuarios'), where('unidade', '==', eu.unidade || 'colegio'));
          unsubUsuarios = onSnapshot(alvo, (snapshot: any) => {
            const list: Usuario[] = [];
            snapshot.forEach((docSnap: any) => {
              list.push({ ...docSnap.data(), id: docSnap.id } as Usuario);
            });
            // O próprio cadastro entra sempre: sem o campo `unidade` ele não
            // casaria com o filtro e a pessoa levaria "não autorizado".
            // ⚠️ E vale SEMPRE o do servidor (`eu`, do getDoc): com o cache
            // persistente, a escuta responde primeiro do disco, e um Admin
            // rebaixado aparecia por um instante ainda como Admin (revisão de
            // segurança, 16/10/2026).
            const semEu = list.filter(u => u.id !== snap.id);
            list.length = 0; list.push(...semEu, { ...eu, id: snap.id } as Usuario);
            setUsuarios(list);
          }, semPermissao);
        })
        .catch((error: any) => {
          // Sem cadastro, a regra nega até o próprio documento (07/12/2026):
          // é este o sinal da tela "acesso não liberado" (lib/acessoLogin).
          if (vivo) setCadastro(situacaoDaLeitura({ erro: error?.code || '' }));
          semPermissao(error);
        });

      // 2. Sedes Realtime Sync
      const unsubSedes = onSnapshot(collection(db, 'sedes'), (snapshot: any) => {
        const list: Sede[] = [];
        snapshot.forEach((docSnap: any) => {
          list.push({ ...docSnap.data(), id: docSnap.id } as Sede);
        });
        setSedes(list);
      });

      // 3. Regioes Realtime Sync
      const unsubRegioes = onSnapshot(collection(db, 'regioes'), (snapshot: any) => {
        const list: Regiao[] = [];
        snapshot.forEach((docSnap: any) => {
          list.push({ ...docSnap.data(), id: docSnap.id } as Regiao);
        });
        setRegioes(list);
      });

      // 4. Cargos Realtime Sync
      const unsubCargos = onSnapshot(collection(db, 'cargos'), (snapshot: any) => {
        const list: Cargo[] = [];
        snapshot.forEach((docSnap: any) => {
          list.push({ ...docSnap.data(), id: docSnap.id } as Cargo);
        });
        setCargos(list);
      });

      // 5. Setores Realtime Sync
      const unsubSetores = onSnapshot(collection(db, 'setores'), (snapshot: any) => {
        const list: Setor[] = [];
        snapshot.forEach((docSnap: any) => {
          list.push({ ...docSnap.data(), id: docSnap.id } as Setor);
        });
        setSetores(list);
        setLoading(false);
      }, (error: any) => {
        console.warn("Permissão de leitura negada para setores:", error);
        setLoading(false);
      });

      return () => {
        vivo = false;
        unsubUsuarios();
        unsubSedes();
        unsubRegioes();
        unsubCargos();
        unsubSetores();
      };
    } else if (!isFirebaseEnabled) {
      // Local fallbacks (modo demonstração)
      loadLocalFallback();
    } else {
      // Firebase ativo, mas sem usuário autenticado: não assina (evita
      // permission-denied). Loading fica TRUE: a tela de login usa authReady, e
      // manter true evita 1 frame de shell vazio quando o login resolve (piscada).
      setLoading(true);
      // Saiu: a próxima conta começa "carregando" — sem isto, a conta B (com
      // cadastro) via por um instante a tela de acesso não liberado da A.
      setCadastro('carregando');
    }
  }, [currentUser]);

  const loadLocalFallback = () => {
    setUsingFirebase(false);

    // Users
    const storedUsers = localStorage.getItem(USERS_LOCAL_KEY);
    if (storedUsers) {
      const parsed = JSON.parse(storedUsers);
      setUsuarios(Array.isArray(parsed) ? parsed : []);
    } else {
      setUsuarios(defaultUsuarios);
      localStorage.setItem(USERS_LOCAL_KEY, JSON.stringify(defaultUsuarios));
    }

    // Sedes
    const storedSedes = localStorage.getItem(SEDES_LOCAL_KEY);
    if (storedSedes) {
      const parsed = JSON.parse(storedSedes);
      setSedes(Array.isArray(parsed) ? parsed : []);
    } else {
      setSedes(defaultSedes);
      localStorage.setItem(SEDES_LOCAL_KEY, JSON.stringify(defaultSedes));
    }

    // Regioes
    const storedRegioes = localStorage.getItem(REGIOES_LOCAL_KEY);
    if (storedRegioes) {
      const parsed = JSON.parse(storedRegioes);
      setRegioes(Array.isArray(parsed) ? parsed : []);
    } else {
      setRegioes(defaultRegioes);
      localStorage.setItem(REGIOES_LOCAL_KEY, JSON.stringify(defaultRegioes));
    }

    // Cargos
    const storedCargos = localStorage.getItem(CARGOS_LOCAL_KEY);
    if (storedCargos) {
      const parsed = JSON.parse(storedCargos);
      setCargos(Array.isArray(parsed) ? parsed : []);
    } else {
      setCargos(defaultCargos);
      localStorage.setItem(CARGOS_LOCAL_KEY, JSON.stringify(defaultCargos));
    }

    // Setores
    const storedSetores = localStorage.getItem(SETORES_LOCAL_KEY);
    if (storedSetores) {
      const parsed = JSON.parse(storedSetores);
      const list = Array.isArray(parsed) ? parsed : [];
      setSetores(list);
    } else {
      setSetores(defaultSetores);
      localStorage.setItem(SETORES_LOCAL_KEY, JSON.stringify(defaultSetores));
    }

    setLoading(false);
  };

  // Compute Active Auth Role based on current user email
  useEffect(() => {
    if (!currentUser) {
      setIsAuthorized(false);
      return;
    }

    const email = currentUser.email?.toLowerCase();

    // Sem admin bootstrap hardcoded: o papel vem sempre do cadastro em `usuarios`.
    const matched = usuarios.find(u => u.email && u.email.toLowerCase() === email);
    if (matched) {
      setSelectedRole(matched.role);
      localStorage.setItem('ats_simulated_role', matched.role);
      setIsAuthorized(true);
      if (matched.sede) {
        setSelectedSede(matched.sede);
        localStorage.setItem('ats_simulated_sede', matched.sede);
      }
    } else {
      // Default fallback if authenticated but not registered
      setSelectedRole('Analista');
      localStorage.setItem('ats_simulated_role', 'Analista');
      
      if (loading) {
        setIsAuthorized(true);
      } else {
        setIsAuthorized(false);
      }
    }
  }, [currentUser, usuarios, loading]);

  // Operations: Users
  // Unidade denormalizada no doc do usuário (Colégio × Universidade, pela região
  // da sede). As Firestore Rules usam isto p/ escopar o Coordenador no servidor
  // (regras não conseguem cruzar nome-de-sede → região).
  const unidadeDaSede = (nomeSede?: string, existente?: Usuario): 'colegio' | 'universidade' => unidadeDoCadastro({
    sede: nomeSede,
    sedes,
    existente,
    ator: usuarios.find(u => (u.email || '').toLowerCase() === (currentUser?.email || '').toLowerCase()),
  });

  const addUsuario = async (email: string, role: UserRole, sede?: string, nome?: string) => {
    const cleanEmail = email.trim();
    if (!cleanEmail) return;

    if (usingFirebase && db) {
      try {
        await setDoc(doc(db, 'usuarios', cleanEmail), {
          email: cleanEmail,
          nome: (nome || '').trim(),
          role,
          sede: sede || '',
          unidade: unidadeDaSede(sede)
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `usuarios/${cleanEmail}`);
      }
    } else {
      const newUser: Usuario = {
        id: `local_user_${Date.now()}`,
        email: cleanEmail,
        nome: (nome || '').trim(),
        role,
        sede: sede || '',
        unidade: unidadeDaSede(sede)
      };
      const updated = [...usuarios.filter(u => (u.email || '').toLowerCase() !== cleanEmail.toLowerCase()), newUser];
      setUsuarios(updated);
      localStorage.setItem(USERS_LOCAL_KEY, JSON.stringify(updated));
    }
  };

  const deleteUsuario = async (id: string) => {
    if (usingFirebase && db) {
      try {
        await deleteDoc(doc(db, 'usuarios', id));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `usuarios/${id}`);
      }
    } else {
      const updated = usuarios.filter(u => u.id !== id && u.email !== id);
      setUsuarios(updated);
      localStorage.setItem(USERS_LOCAL_KEY, JSON.stringify(updated));
    }
  };

  const updateUsuario = async (id: string, email: string, role: UserRole, sede?: string, nome?: string) => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) return;

    // `nome` só entra quando veio. Ausente, NÃO vira string vazia: quem chamar
    // sem ele (um ajuste de papel em lote, por exemplo) não pode apagar o nome
    // que o RH digitou — é o nome que vai no assunto do e-mail diário.
    const dados = {
      email: cleanEmail,
      role,
      sede: sede || '',
      unidade: unidadeDaSede(sede, usuarios.find(u => u.id === id || u.email === id)),
      ...(nome !== undefined ? { nome: nome.trim() } : {}),
    };

    if (usingFirebase && db) {
      try {
        if (id !== cleanEmail) {
          await deleteDoc(doc(db, 'usuarios', id));
          await setDoc(doc(db, 'usuarios', cleanEmail), dados);
        } else {
          // `merge`: sem ele o setDoc SUBSTITUI o documento, e um campo não
          // mandado nesta chamada (o nome) seria apagado em silêncio.
          await setDoc(doc(db, 'usuarios', id), dados, { merge: true });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `usuarios/${id}`);
      }
    } else {
      const updated = usuarios.map(u => {
        if (u.id === id || u.email === id) {
          return { ...u, ...dados };
        }
        return u;
      });
      setUsuarios(updated);
      localStorage.setItem(USERS_LOCAL_KEY, JSON.stringify(updated));
    }
  };

  // Operations: Sede
  const addSede = async (nome: string, regiao: string, sigla?: string) => {
    const cleanNome = nome.trim();
    if (!cleanNome) return;

    if (usingFirebase && db) {
      try {
        await addDoc(collection(db, 'sedes'), {
          nome: cleanNome,
          regiao,
          sigla: sigla ? sigla.trim().toUpperCase() : ''
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, 'sedes');
      }
    } else {
      const newSede: Sede = {
        id: `local_sede_${Date.now()}`,
        nome: cleanNome,
        regiao,
        sigla: sigla ? sigla.trim().toUpperCase() : ''
      };
      const updated = [...sedes, newSede];
      setSedes(updated);
      localStorage.setItem(SEDES_LOCAL_KEY, JSON.stringify(updated));
    }
  };

  const deleteSede = async (id: string) => {
    if (usingFirebase && db) {
      try {
        await deleteDoc(doc(db, 'sedes', id));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `sedes/${id}`);
      }
    } else {
      const updated = sedes.filter(s => s.id !== id);
      setSedes(updated);
      localStorage.setItem(SEDES_LOCAL_KEY, JSON.stringify(updated));
    }
  };

  const updateSede = async (id: string, nome: string, regiao: string, sigla?: string) => {
    const cleanNome = nome.trim();
    if (!cleanNome) return;

    if (usingFirebase && db) {
      try {
        await updateDoc(doc(db, 'sedes', id), {
          nome: cleanNome,
          regiao,
          sigla: sigla ? sigla.trim().toUpperCase() : ''
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `sedes/${id}`);
      }
    } else {
      const updated = sedes.map(s => s.id === id ? { ...s, nome: cleanNome, regiao, sigla: sigla ? sigla.trim().toUpperCase() : '' } : s);
      setSedes(updated);
      localStorage.setItem(SEDES_LOCAL_KEY, JSON.stringify(updated));
    }
  };

  // Operations: Regiao
  const addRegiao = async (nome: string) => {
    const cleanNome = nome.trim();
    if (!cleanNome) return;

    if (usingFirebase && db) {
      try {
        await addDoc(collection(db, 'regioes'), {
          nome: cleanNome
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, 'regioes');
      }
    } else {
      const newRegiao: Regiao = {
        id: `local_regiao_${Date.now()}`,
        nome: cleanNome
      };
      const updated = [...regioes, newRegiao];
      setRegioes(updated);
      localStorage.setItem(REGIOES_LOCAL_KEY, JSON.stringify(updated));
    }
  };

  const deleteRegiao = async (id: string) => {
    if (usingFirebase && db) {
      try {
        await deleteDoc(doc(db, 'regioes', id));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `regioes/${id}`);
      }
    } else {
      const updated = regioes.filter(r => r.id !== id);
      setRegioes(updated);
      localStorage.setItem(REGIOES_LOCAL_KEY, JSON.stringify(updated));
    }
  };

  const updateRegiao = async (id: string, nome: string) => {
    const cleanNome = nome.trim();
    if (!cleanNome) return;

    if (usingFirebase && db) {
      try {
        await updateDoc(doc(db, 'regioes', id), {
          nome: cleanNome
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `regioes/${id}`);
      }
    } else {
      const updated = regioes.map(r => r.id === id ? { ...r, nome: cleanNome } : r);
      setRegioes(updated);
      localStorage.setItem(REGIOES_LOCAL_KEY, JSON.stringify(updated));
    }
  };

  // Operations: Cargo
  const addCargo = async (nome: string) => {
    const cleanNome = nome.trim();
    if (!cleanNome) return;
    const corpo = { nome: cleanNome };

    if (usingFirebase && db) {
      try {
        await addDoc(collection(db, 'cargos'), corpo);
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, 'cargos');
      }
    } else {
      const newCargo: Cargo = { id: `local_cargo_${Date.now()}`, ...corpo };
      const updated = [...cargos, newCargo];
      setCargos(updated);
      localStorage.setItem(CARGOS_LOCAL_KEY, JSON.stringify(updated));
    }
  };

  const deleteCargo = async (id: string) => {
    if (usingFirebase && db) {
      try {
        await deleteDoc(doc(db, 'cargos', id));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `cargos/${id}`);
      }
    } else {
      const updated = cargos.filter(c => c.id !== id);
      setCargos(updated);
      localStorage.setItem(CARGOS_LOCAL_KEY, JSON.stringify(updated));
    }
  };

  // Operations: Setor
  const addSetor = async (nome: string) => {
    const cleanNome = nome.trim();
    if (!cleanNome) return;

    if (usingFirebase && db) {
      try {
        await addDoc(collection(db, 'setores'), {
          nome: cleanNome
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, 'setores');
      }
    } else {
      const newSetor: Setor = {
        id: `local_setor_${Date.now()}`,
        nome: cleanNome
      };
      const updated = [...setores, newSetor];
      setSetores(updated);
      localStorage.setItem(SETORES_LOCAL_KEY, JSON.stringify(updated));
    }
  };

  const deleteSetor = async (id: string) => {
    if (usingFirebase && db) {
      try {
        await deleteDoc(doc(db, 'setores', id));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, `setores/${id}`);
      }
    } else {
      const updated = setores.filter(s => s.id !== id);
      setSetores(updated);
      localStorage.setItem(SETORES_LOCAL_KEY, JSON.stringify(updated));
    }
  };

  return {
    usuarios,
    sedes,
    regioes,
    cargos,
    setores,
    loading,
    cadastro,
    isAuthorized,
    usingFirebase,
    userRole,
    isAdmin,
    isViewer,
    selectedRole,
    setSelectedRole: changeSelectedRole,
    selectedSede,
    setSelectedSede: changeSelectedSede,
    addUsuario,
    updateUsuario,
    deleteUsuario,
    addSede,
    updateSede,
    deleteSede,
    addRegiao,
    updateRegiao,
    deleteRegiao,
    addCargo,
    deleteCargo,
    addSetor,
    deleteSetor
  };
}
