/* =====================================================================
   ARGON - PAINEL DE PEDIDOS
   Login por Nome (ADM: MatheusVilar), Botões de Pedidos por Indústria,
   Detalhe em Tabela + Sinalização Amarela (Triângulo) para Produtos em UN
   ===================================================================== */
(() => {
'use strict';

const ADMIN_LOGIN_NORM = 'matheusvilar';
const LS_SESSION = 'argon_pedidos_session_v1';
const LS_USERS = 'argon_pedidos_users_v1';
const LS_UNITS = 'argon_pedidos_units_v1';

const SB_CFG = window.ARGON_SUPABASE || null;
const SB = (SB_CFG && window.supabase)
  ? window.supabase.createClient(SB_CFG.url, SB_CFG.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    })
  : null;

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
const norm = s => String(s ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
const normLogin = s => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
const nf = (v, d = 0) => (v == null || isNaN(v)) ? '—' : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });
const brl2 = v => (v == null || isNaN(v)) ? '—' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 2 });

const WARN_TRI_SVG = `<svg class="warn-tri-svg" viewBox="0 0 24 24" width="17" height="17" fill="none" aria-label="Atenção: produto em unidade">
  <path d="M12 3L22 20H2L12 3Z" fill="rgba(251,191,36,.28)" stroke="#fbbf24" stroke-width="2.1" stroke-linejoin="round"/>
  <path d="M12 9V13.8" stroke="#fbbf24" stroke-width="2.2" stroke-linecap="round"/>
  <circle cx="12" cy="17" r="1.25" fill="#fbbf24"/>
</svg>`;

/* ---------------- Mapeamento de Logos das Indústrias ---------------- */
const LOGOS_IND = [
  { match: ['coqueiro'], src: 'img/industrias/camil-coqueiro.png' },
  { match: ['uniao', 'união'], src: 'img/industrias/camil-uniao.png' },
  { match: ['camil'], src: 'img/industrias/camil.png' },
  { match: ['predilecta'], src: 'img/industrias/predilecta.png' },
  { match: ['melitta'], src: 'img/industrias/melitta.png' },
  { match: ['magro'], src: 'img/industrias/magro.png' },
  { match: ['mabel'], src: 'img/industrias/mabel.png' },
  { match: ['alianca', 'aliança', 'nova alianca'], src: 'img/industrias/alianca.png' },
  { match: ['soin', 'secar'], src: 'img/industrias/soin-secar.png' },
  { match: ['nadir'], src: 'img/industrias/nadir.png' },
  { match: ['dover'], src: 'img/industrias/dover-roll.png' },
  { match: ['pepsico', 'pepsi'], src: 'img/industrias/pepsico.png' },
  { match: ['unilever hc', 'home care'], src: 'img/industrias/unilever-hc.png' },
  { match: ['unilever'], src: 'img/industrias/unilever-nutrition.png' },
  { match: ['pinati'], src: 'img/industrias/pinati.png', cls: 'pinati' }
];

function logoIndustriaHTML(nomeInd) {
  const n = norm(nomeInd);
  const found = LOGOS_IND.find(l => l.match.some(m => n.includes(norm(m))));
  if (found) {
    return `<span class="ped-ind-logo ${found.cls || ''}"><img src="${found.src}" alt="${esc(nomeInd)}"></span>`;
  }
  const sigla = String(nomeInd || '?').trim().split(/\s+/).map(p => p[0]).join('').slice(0, 3).toUpperCase() || 'IND';
  return `<span class="ped-ind-sigla">${esc(sigla)}</span>`;
}

/* ---------------- Estado Global ---------------- */
let DATA = window.PEDIDOS_DATA || { pedidos: [], catalogo: {}, geradoEm: '—' };
let SESSION = null; // { id, login, nome, is_admin }
let CLOUD_READY = false;
let UNITS_MAP = {}; // { cod: { cod_produto, descricao, fator_conversao, observacao, atualizado_por, atualizado_em } }
let USERS_LIST = [];

const state = {
  pagina: 'pedidos',
  pedidoSelId: null,
  buscaPedidos: '',
  filtroInd: '',
  soComUn: false,
  buscaItens: '',
  soUnDetalhe: false,
  sortCol: null,
  sortAsc: true,
  buscaListaUn: ''
};

/* ---------------- Camada de Armazenamento (Supabase + Fallback Local) ---------------- */
function lsGet(k, def) {
  try {
    const v = localStorage.getItem(k);
    return v ? JSON.parse(v) : def;
  } catch { return def; }
}
function lsSet(k, v) {
  try { localStorage.setItem(k, JSON.stringify(v)); } catch {}
}

function getLocalUsers() {
  let list = lsGet(LS_USERS, null);
  if (!Array.isArray(list) || !list.length) {
    list = [{
      id: 'adm-matheusvilar',
      login: 'MatheusVilar',
      nome: 'Matheus Vilar',
      is_admin: true,
      ativo: true,
      criado_em: new Date().toISOString(),
      ultimo_acesso: null
    }];
    lsSet(LS_USERS, list);
  }
  if (!list.some(u => normLogin(u.login) === ADMIN_LOGIN_NORM)) {
    list.unshift({
      id: 'adm-matheusvilar',
      login: 'MatheusVilar',
      nome: 'Matheus Vilar',
      is_admin: true,
      ativo: true,
      criado_em: new Date().toISOString(),
      ultimo_acesso: null
    });
    lsSet(LS_USERS, list);
  }
  return list;
}

function getLocalUnits() {
  const arr = lsGet(LS_UNITS, []);
  return Array.isArray(arr) ? arr : [];
}

function isRpcMissingError(err) {
  if (!err) return false;
  const msg = String(err.message || err.details || err.hint || '').toLowerCase();
  const code = String(err.code || '').toUpperCase();
  return code === 'PGRST202' || code === '42883' || msg.includes('could not find the function') || msg.includes('does not exist') || msg.includes('failed to fetch') || msg.includes('network');
}

async function apiLogin(loginInput) {
  const limpo = String(loginInput || '').trim();
  if (!limpo) throw new Error('Informe seu nome de login.');

  if (SB) {
    const { data, error } = await SB.rpc('pedidos_login', { p_login: limpo });
    if (!error && data) {
      CLOUD_READY = true;
      return data;
    }
    if (error && !isRpcMissingError(error)) {
      CLOUD_READY = true;
      throw new Error(error.message || 'Login não autorizado.');
    }
  }

  // Fallback local (caso o SQL ainda não tenha sido rodado no Supabase)
  CLOUD_READY = false;
  const users = getLocalUsers();
  const found = users.find(u => normLogin(u.login) === normLogin(limpo));
  if (!found) {
    throw new Error('Login não encontrado. Solicite acesso ao administrador MatheusVilar.');
  }
  if (!found.ativo) {
    throw new Error('Este login está desativado. Fale com MatheusVilar.');
  }
  found.ultimo_acesso = new Date().toISOString();
  lsSet(LS_USERS, users);
  return { id: found.id, login: found.login, nome: found.nome || found.login, is_admin: !!found.is_admin, ativo: true };
}

async function apiCarregarBaseNuvem() {
  if (!SB || !CLOUD_READY || !SESSION) return false;
  try {
    const { data, error } = await SB.rpc('pedidos_get_base', { p_login: SESSION.login });
    if (!error && data && Array.isArray(data.pedidos) && data.pedidos.length > 0) {
      const isoLocal = DATA.geradoIso || '';
      const isoCloud = data.geradoIso || '';
      if (isoCloud >= isoLocal || !DATA.pedidos || DATA.pedidos.length === 0) {
        const catExistente = DATA.catalogo || {};
        const catNovo = data.catalogo && Object.keys(data.catalogo).length ? Object.assign({}, catExistente, data.catalogo) : catExistente;
        DATA = Object.assign({}, data, { catalogo: catNovo });
        return true;
      }
    }
  } catch {}
  return false;
}

async function apiSalvarBaseNuvem(novoData) {
  if (!SB || !CLOUD_READY || !SESSION) return { ok: false, motivo: 'offline' };
  // Envia pedidos completos + metadados (sem reenviar os 8.871 itens do catálogo inteiro para ficar instantâneo)
  const payloadLeve = {
    versao: novoData.versao || 1,
    geradoEm: novoData.geradoEm,
    geradoIso: novoData.geradoIso,
    totalPedidos: (novoData.pedidos || []).length,
    totalProdutosCatalogo: Object.keys(novoData.catalogo || {}).length,
    atualizadoPor: SESSION.login,
    pedidos: novoData.pedidos || []
  };
  const { error } = await SB.rpc('pedidos_salvar_base', {
    p_login: SESSION.login,
    p_payload: payloadLeve
  });
  if (error) {
    if (isRpcMissingError(error)) return { ok: false, motivo: 'rpc_missing' };
    throw new Error(error.message || 'Erro ao gravar na nuvem.');
  }
  return { ok: true };
}

/* ---------------- Pasta Memorizada (IndexedDB + File System Access API) ---------------- */
function openFsDb() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) return reject(new Error('Sem IndexedDB'));
    const req = indexedDB.open('argon_pedidos_fs_v1', 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains('handles')) req.result.createObjectStore('handles');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getSavedDirHandle() {
  try {
    const db = await openFsDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('handles', 'readonly');
      const req = tx.objectStore('handles').get('pasta_pedidos');
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch { return null; }
}

async function saveDirHandle(handle) {
  try {
    const db = await openFsDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction('handles', 'readwrite');
      tx.objectStore('handles').put(handle, 'pasta_pedidos');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {}
}

async function garantirPermissaoPasta(handle) {
  if (!handle || !handle.queryPermission) return false;
  const q = await handle.queryPermission({ mode: 'read' });
  if (q === 'granted') return true;
  const r = await handle.requestPermission({ mode: 'read' });
  return r === 'granted';
}

async function lerArquivosDaPastaHandle(dirHandle) {
  const lista = [];
  for await (const entry of dirHandle.values()) {
    if (entry.kind === 'file' && /\.xlsx$/i.test(entry.name) && !entry.name.startsWith('~$')) {
      const file = await entry.getFile();
      lista.push(file);
    }
  }
  return lista;
}

async function executarAtualizacaoPlanilhas(forcarTrocaPasta = false) {
  if (!window.ARGON_XLSX) {
    toast('Leitor de planilhas não carregado. Recarregue a página (F5).');
    return;
  }
  const btns = [$('#btnAtualizarPlanilhas'), $('#btnTopAtualizar')].filter(Boolean);
  const setLoading = on => btns.forEach(b => { b.disabled = on; b.classList.toggle('loading', on); });

  try {
    // 1. Navegador com suporte a pasta memorizada (Chrome / Edge)
    if (typeof window.showDirectoryPicker === 'function') {
      let dirHandle = forcarTrocaPasta ? null : await getSavedDirHandle();
      if (dirHandle) {
        const okPerm = await garantirPermissaoPasta(dirHandle).catch(() => false);
        if (!okPerm) dirHandle = null;
      }
      if (!dirHandle) {
        toast('Selecione a pasta <b>PEDIDOS INDUSTRIAS</b> (ficará memorizada para os próximos cliques!).', 5500);
        dirHandle = await window.showDirectoryPicker({ id: 'argon-pedidos-dir', mode: 'read' });
        await saveDirHandle(dirHandle);
      }

      setLoading(true);
      const arquivos = await lerArquivosDaPastaHandle(dirHandle);
      await finalizarImportacaoArquivos(arquivos, dirHandle.name);
      return;
    }

    // 2. Fallback para navegadores sem showDirectoryPicker
    const inp = $('#inpPastaFallback');
    if (inp) {
      inp.value = '';
      inp.click();
    } else {
      toast('Seu navegador não suporta seleção direta de pasta. Use Chrome ou Edge.');
    }
  } catch (err) {
    if (err && err.name === 'AbortError') return; // usuário cancelou janela
    toast('Erro ao ler planilhas: ' + esc(err.message || err));
  } finally {
    setLoading(false);
  }
}

async function finalizarImportacaoArquivos(arquivos, nomePasta = '') {
  if (!arquivos || !arquivos.length) {
    toast('Nenhuma planilha <code>.xlsx</code> encontrada na pasta selecionada.');
    return;
  }
  const novoData = await window.ARGON_XLSX.processarPlanilhas(arquivos, DATA.catalogo || {});
  if (!novoData.pedidos.length) {
    toast('Nenhum arquivo começando com <code>Pedido - Nº ...</code> foi encontrado nessa pasta.');
    return;
  }

  DATA = novoData;
  atualizarUIUsuario();
  atualizarContadoresNav();
  if (state.pagina === 'pedidos') renderPedidos();
  else if (state.pagina === 'unidades') renderUnidades();

  // Salva na nuvem (Supabase) para todos os outros usuários verem na hora!
  try {
    const res = await apiSalvarBaseNuvem(novoData);
    if (res.ok) {
      toast(`✔ <b>${novoData.pedidos.length} ${novoData.pedidos.length === 1 ? 'pedido atualizado' : 'pedidos atualizados'}</b>${nomePasta ? ` da pasta <b>${esc(nomePasta)}</b>` : ''} e publicado na nuvem para todos!`, 5500);
    } else if (res.motivo === 'rpc_missing') {
      toast(`✔ <b>${novoData.pedidos.length} pedido(s) carregado(s) na tela!</b> Falta apenas rodar o SQL rápido de ativação no Supabase para publicar para os outros usuários.`, 7500);
    } else {
      toast(`✔ <b>${novoData.pedidos.length} pedido(s) carregado(s) na tela!</b>`, 4500);
    }
  } catch (err) {
    toast(`Pedidos carregados na tela, mas houve erro ao enviar para a nuvem: ${esc(err.message)}`, 6500);
  }
}

async function apiCarregarUnidades() {
  let list = [];
  if (SB && CLOUD_READY && SESSION) {
    const { data, error } = await SB.rpc('pedidos_listar_unidades', { p_login: SESSION.login });
    if (!error && Array.isArray(data)) {
      list = data;
    } else if (error && isRpcMissingError(error)) {
      CLOUD_READY = false;
      list = getLocalUnits();
    }
  } else {
    list = getLocalUnits();
  }
  UNITS_MAP = {};
  list.forEach(u => {
    const cod = String(u.cod_produto || '').trim();
    if (cod) UNITS_MAP[cod] = u;
  });
}

async function apiSalvarUnidade(cod, descricao, fator, observacao) {
  const codStr = String(cod || '').trim();
  const descFinal = String(descricao || '').trim() || (DATA.catalogo && DATA.catalogo[codStr]) || '';
  const fatorNum = (fator !== '' && fator != null && !isNaN(Number(fator)) && Number(fator) > 0) ? Number(fator) : null;

  if (SB && CLOUD_READY && SESSION) {
    const { data, error } = await SB.rpc('pedidos_salvar_unidade', {
      p_login: SESSION.login,
      p_cod_produto: codStr,
      p_descricao: descFinal,
      p_fator: fatorNum,
      p_observacao: String(observacao || '').trim()
    });
    if (error) throw new Error(error.message || 'Erro ao salvar unidade.');
    UNITS_MAP[codStr] = data;
    return data;
  }

  const list = getLocalUnits().filter(u => String(u.cod_produto) !== codStr);
  const item = {
    cod_produto: codStr,
    descricao: descFinal,
    fator_conversao: fatorNum,
    observacao: String(observacao || '').trim(),
    atualizado_por: SESSION ? SESSION.login : 'Local',
    atualizado_em: new Date().toISOString()
  };
  list.unshift(item);
  lsSet(LS_UNITS, list);
  UNITS_MAP[codStr] = item;
  return item;
}

async function apiRemoverUnidade(cod) {
  const codStr = String(cod || '').trim();
  if (SB && CLOUD_READY && SESSION) {
    const { error } = await SB.rpc('pedidos_remover_unidade', {
      p_login: SESSION.login,
      p_cod_produto: codStr
    });
    if (error) throw new Error(error.message || 'Erro ao remover código.');
  } else {
    const list = getLocalUnits().filter(u => String(u.cod_produto) !== codStr);
    lsSet(LS_UNITS, list);
  }
  delete UNITS_MAP[codStr];
}

async function apiListarUsuarios() {
  if (!SESSION || !SESSION.is_admin) return [];
  if (SB && CLOUD_READY) {
    const { data, error } = await SB.rpc('pedidos_listar_usuarios', { p_admin_login: SESSION.login });
    if (!error && Array.isArray(data)) {
      USERS_LIST = data;
      return data;
    }
    if (error && !isRpcMissingError(error)) throw new Error(error.message);
  }
  USERS_LIST = getLocalUsers();
  return USERS_LIST;
}

async function apiSalvarUsuario({ id, login, nome, ativo }) {
  if (!SESSION || !SESSION.is_admin) throw new Error('Apenas MatheusVilar pode gerenciar logins.');
  const loginLimpo = String(login || '').trim();
  if (loginLimpo.length < 2) throw new Error('Informe um login com pelo menos 2 caracteres.');

  if (SB && CLOUD_READY) {
    const { data, error } = await SB.rpc('pedidos_salvar_usuario', {
      p_admin_login: SESSION.login,
      p_id: id || null,
      p_login: loginLimpo,
      p_nome: String(nome || '').trim(),
      p_ativo: ativo !== false
    });
    if (error) throw new Error(error.message || 'Erro ao salvar login.');
    await apiListarUsuarios();
    return data;
  }

  const users = getLocalUsers();
  const nLogin = normLogin(loginLimpo);
  if (!id) {
    if (users.some(u => normLogin(u.login) === nLogin)) throw new Error('Já existe um usuário com este login.');
    users.push({
      id: 'usr-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      login: loginLimpo,
      nome: String(nome || '').trim(),
      is_admin: false,
      ativo: ativo !== false,
      criado_em: new Date().toISOString(),
      ultimo_acesso: null
    });
  } else {
    const idx = users.findIndex(u => u.id === id);
    if (idx < 0) throw new Error('Usuário não encontrado.');
    if (users[idx].is_admin && (!ativo || nLogin !== ADMIN_LOGIN_NORM)) {
      throw new Error('Não é permitido alterar ou desativar o ADM principal MatheusVilar.');
    }
    if (users.some(u => u.id !== id && normLogin(u.login) === nLogin)) {
      throw new Error('Já existe outro usuário com este login.');
    }
    users[idx].login = loginLimpo;
    users[idx].nome = String(nome || '').trim();
    users[idx].ativo = users[idx].is_admin ? true : (ativo !== false);
  }
  lsSet(LS_USERS, users);
  USERS_LIST = users;
  return users;
}

async function apiExcluirUsuario(id) {
  if (!SESSION || !SESSION.is_admin) throw new Error('Apenas MatheusVilar pode excluir logins.');
  if (SB && CLOUD_READY) {
    const { error } = await SB.rpc('pedidos_excluir_usuario', {
      p_admin_login: SESSION.login,
      p_id: id
    });
    if (error) throw new Error(error.message || 'Erro ao excluir login.');
    await apiListarUsuarios();
    return;
  }
  const users = getLocalUsers();
  const target = users.find(u => u.id === id);
  if (target && target.is_admin) throw new Error('Não é permitido excluir o ADM principal MatheusVilar.');
  const next = users.filter(u => u.id !== id);
  lsSet(LS_USERS, next);
  USERS_LIST = next;
}

/* ---------------- Auxiliares de Pedidos ---------------- */
function isItemUn(cod) {
  return !!UNITS_MAP[String(cod || '').trim()];
}

function contarItensUnDoPedido(ped) {
  return (ped.itens || []).filter(it => isItemUn(it.cod)).length;
}

function fmtDataHoraIso(iso) {
  if (!iso) return 'Nunca';
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
  } catch { return '—'; }
}

/* ---------------- Renderização: Sidebar & Topo ---------------- */
function atualizarUIUsuario() {
  const isAdm = !!(SESSION && SESSION.is_admin);
  const uc = $('#userCard');
  if (uc) uc.style.display = SESSION ? 'block' : 'none';
  if ($('#userCardName')) $('#userCardName').textContent = SESSION ? SESSION.login : '—';
  if ($('#userCardSub')) $('#userCardSub').textContent = SESSION ? (SESSION.nome && SESSION.nome !== SESSION.login ? SESSION.nome : (isAdm ? 'Administrador Geral' : 'Acesso aos Pedidos')) : '—';
  const badge = $('#userRoleBadge');
  if (badge) {
    badge.textContent = isAdm ? 'ADM' : 'Usuário';
    badge.className = 'user-role-badge ' + (isAdm ? 'role-admin' : 'role-user');
  }
  const navUsr = $('#navUsuarios');
  if (navUsr) navUsr.style.display = isAdm ? 'flex' : 'none';

  if ($('#geradoEm')) $('#geradoEm').textContent = DATA.geradoEm || '—';
  const cp = $('#cloudPill');
  if (cp) {
    if (CLOUD_READY) {
      cp.textContent = '● Nuvem sincronizada';
      cp.className = 'cloud-pill';
    } else {
      cp.textContent = '● Base Online · Config local';
      cp.className = 'cloud-pill local';
    }
  }
  if ($('#syncNotice')) {
    $('#syncNotice').style.display = (isAdm && !CLOUD_READY) ? 'flex' : 'none';
  }
}

function atualizarContadoresNav() {
  const peds = DATA.pedidos || [];
  if ($('#navCountPedidos')) $('#navCountPedidos').textContent = peds.length;
  if ($('#navCountUn')) $('#navCountUn').textContent = Object.keys(UNITS_MAP).length;
}

function irPara(pagina) {
  if (pagina === 'usuarios' && (!SESSION || !SESSION.is_admin)) {
    pagina = 'pedidos';
  }
  state.pagina = pagina;
  $$('.nav-item').forEach(a => a.classList.toggle('active', a.dataset.page === pagina));
  $$('.page').forEach(p => p.classList.toggle('active', p.id === 'pg-' + pagina));
  $('#sidebar').classList.remove('open');

  const titulos = {
    pedidos: ['Argon - Painel de Pedidos', 'Selecione um pedido abaixo para abrir os produtos, valores e quantidades'],
    unidades: ['Produtos em Unidade (UN)', 'Defina quais códigos vêm em unidade (UN) para sinalização em amarelo nos pedidos'],
    usuarios: ['Gerenciar Logins', 'Crie, ative, edite ou remova os nomes de login com acesso ao painel']
  };
  const [t, s] = titulos[pagina] || titulos.pedidos;
  if ($('#pageTitle')) $('#pageTitle').textContent = t;
  if ($('#pageSub')) $('#pageSub').textContent = s;

  if (pagina === 'pedidos') renderPedidos();
  if (pagina === 'unidades') renderUnidades();
  if (pagina === 'usuarios') renderUsuarios();
}

/* ---------------- Renderização: Página Pedidos ---------------- */
function preencherFiltroIndustrias() {
  const sel = $('#filtroIndustria');
  if (!sel) return;
  const atual = sel.value;
  const inds = [...new Set((DATA.pedidos || []).map(p => p.industria).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  sel.innerHTML = '<option value="">Todas as indústrias</option>' + inds.map(i => `<option value="${esc(i)}">${esc(i)}</option>`).join('');
  if (inds.includes(atual)) sel.value = atual;
}

function getPedidosFiltrados() {
  const q = norm(state.buscaPedidos);
  return (DATA.pedidos || []).filter(p => {
    if (state.filtroInd && p.industria !== state.filtroInd) return false;
    if (state.soComUn && contarItensUnDoPedido(p) === 0) return false;
    if (q) {
      const bateCab = norm(p.numero).includes(q) || norm(p.industria).includes(q);
      const bateItem = (p.itens || []).some(it => norm(it.cod).includes(q) || norm(it.desc).includes(q));
      if (!bateCab && !bateItem) return false;
    }
    return true;
  });
}

function renderPedidos() {
  atualizarContadoresNav();
  preencherFiltroIndustrias();
  const todos = DATA.pedidos || [];
  const filtrados = getPedidosFiltrados();

  const totalPedidos = filtrados.length;
  const totalItens = filtrados.reduce((s, p) => s + (p.qtdItens || 0), 0);
  const totalCaixas = filtrados.reduce((s, p) => s + (p.qtdCaixas || 0), 0);
  const totalValor = filtrados.reduce((s, p) => s + (p.valorTotal || 0), 0);
  const totalAlertasUn = filtrados.reduce((s, p) => s + contarItensUnDoPedido(p), 0);
  const pedsComUn = filtrados.filter(p => contarItensUnDoPedido(p) > 0).length;

  $('#kpiPedidos').innerHTML = `
    <div class="kpi" style="--d:.16s">
      <div class="kpi-l">Pedidos Carregados</div>
      <div class="kpi-v">${nf(totalPedidos)}</div>
      <div class="kpi-s">${totalPedidos === todos.length ? 'Todos os pedidos da pasta' : `de ${nf(todos.length)} no total`}</div>
    </div>
    <div class="kpi" style="--d:.22s;--accent:linear-gradient(90deg,#38bdf8,#818cf8)">
      <div class="kpi-l">Quantidade de Itens</div>
      <div class="kpi-v">${nf(totalItens)}</div>
      <div class="kpi-s">SKUs listados nos pedidos</div>
    </div>
    <div class="kpi" style="--d:.28s;--accent:linear-gradient(90deg,#a78bfa,#f472b6)">
      <div class="kpi-l">Total de Caixas / Qtd</div>
      <div class="kpi-v">${nf(totalCaixas)}</div>
      <div class="kpi-s">Soma da coluna de quantidades</div>
    </div>
    <div class="kpi" style="--d:.34s;--accent:linear-gradient(90deg,#34d399,#22d3ee)">
      <div class="kpi-l">Valor Total dos Pedidos</div>
      <div class="kpi-v" style="color:var(--green)">${brl2(totalValor)}</div>
      <div class="kpi-s">Soma geral de todos os itens</div>
    </div>
    <div class="kpi ${totalAlertasUn > 0 ? 'kpi-warn' : ''}" style="--d:.40s">
      <div class="kpi-l">Atenção · Itens em UN</div>
      <div class="kpi-v" style="color:${totalAlertasUn > 0 ? 'var(--amber)' : 'var(--muted)'}">${nf(totalAlertasUn)}</div>
      <div class="kpi-s">${totalAlertasUn > 0 ? `Em ${pedsComUn} ${pedsComUn === 1 ? 'pedido' : 'pedidos'} sinalizado(s)` : 'Nenhum item em UN nos pedidos'}</div>
    </div>
  `;

  $('#tagQtdPedidos').textContent = `${filtrados.length} ${filtrados.length === 1 ? 'pedido' : 'pedidos'}`;

  if (state.pedidoSelId) {
    const ped = todos.find(p => p.id === state.pedidoSelId);
    if (ped) {
      $('#pedidosListaWrap').style.display = 'none';
      $('#pedidosFilterBar').style.display = 'none';
      $('#pedidoDetalheWrap').style.display = 'block';
      renderDetalhePedido(ped);
      return;
    } else {
      state.pedidoSelId = null;
    }
  }

  $('#pedidosListaWrap').style.display = 'block';
  $('#pedidosFilterBar').style.display = 'flex';
  $('#pedidoDetalheWrap').style.display = 'none';

  const grid = $('#pedidosGrid');
  if (!filtrados.length) {
    grid.innerHTML = `<div class="card empty" style="grid-column:1/-1">
      <div style="font-size:28px;opacity:.6">📦</div>
      <div><b>Nenhum pedido encontrado</b></div>
      <div class="muted" style="font-size:12.5px">Coloque planilhas "Pedido - Nº ... - INDÚSTRIA.xlsx" na pasta PEDIDOS INDUSTRIAS e rode o atualizador.</div>
    </div>`;
    return;
  }

  grid.innerHTML = filtrados.map((p, i) => {
    const qtdUn = contarItensUnDoPedido(p);
    return `
      <button type="button" class="pedido-btn ${qtdUn > 0 ? 'tem-alerta' : ''}" data-ped-id="${esc(p.id)}" style="--d:${(0.22 + i * 0.05).toFixed(2)}s">
        <div class="ped-top">
          <span class="ped-kicker">Pedido</span>
          ${qtdUn > 0 ? `<span class="ped-alerta-pill">${WARN_TRI_SVG} Atenção · ${qtdUn} UN</span>` : `<span class="tag">${esc(p.atualizadoEm || '')}</span>`}
        </div>
        <div class="ped-num">Nº ${esc(p.numero)}</div>
        <div class="ped-ind-row">
          ${logoIndustriaHTML(p.industria)}
          <span class="ped-ind-nome">${esc(p.industria)}</span>
        </div>
        <div class="ped-stats">
          <div class="ped-stat">
            <span>Qtd. de Itens</span>
            <strong>${nf(p.qtdItens)} itens</strong>
          </div>
          <div class="ped-stat">
            <span>Qtd. Caixas</span>
            <strong>${nf(p.qtdCaixas)}</strong>
          </div>
          <div class="ped-stat full">
            <span>Valor Total</span>
            <strong>${brl2(p.valorTotal)}</strong>
          </div>
        </div>
        <div class="ped-cta">
          <span>Clique para abrir a tabela</span>
          <b>Ver itens →</b>
        </div>
      </button>
    `;
  }).join('');

  $$('.pedido-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.pedidoSelId = btn.dataset.pedId;
      state.buscaItens = '';
      state.soUnDetalhe = false;
      state.sortCol = null;
      if ($('#buscaItensPedido')) $('#buscaItensPedido').value = '';
      renderPedidos();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });
}

function renderDetalhePedido(ped) {
  const todos = DATA.pedidos || [];
  const qtdUn = contarItensUnDoPedido(ped);

  // Switcher rápido para alternar entre pedidos sem precisar voltar
  const sw = $('#detSwitcher');
  if (sw) {
    sw.innerHTML = todos.length > 1 ? todos.map(p => {
      const u = contarItensUnDoPedido(p);
      return `<button type="button" class="det-sw-btn ${p.id === ped.id ? 'on' : ''} ${u > 0 ? 'warn' : ''}" data-sw-id="${esc(p.id)}">${u > 0 ? '⚠ ' : ''}Nº ${esc(p.numero)} · ${esc(p.industria)}</button>`;
    }).join('') : '';
    $$('.det-sw-btn').forEach(b => b.addEventListener('click', () => {
      state.pedidoSelId = b.dataset.swId;
      state.buscaItens = '';
      state.soUnDetalhe = false;
      if ($('#buscaItensPedido')) $('#buscaItensPedido').value = '';
      renderPedidos();
    }));
  }

  $('#detLogoWrap').innerHTML = logoIndustriaHTML(ped.industria);
  $('#detTitulo').textContent = `Pedido Nº ${ped.numero}`;
  $('#detIndustria').textContent = ped.industria;
  $('#detArquivo').textContent = `${ped.arquivo || ''} · atualizado em ${ped.atualizadoEm || '—'}`;

  $('#detMetrics').innerHTML = `
    <div class="det-metric">
      <span>Nº do Pedido</span>
      <strong>${esc(ped.numero)}</strong>
    </div>
    <div class="det-metric">
      <span>Qtd. de Itens</span>
      <strong>${nf(ped.qtdItens)}</strong>
    </div>
    <div class="det-metric">
      <span>Qtd. Caixas / UN</span>
      <strong>${nf(ped.qtdCaixas)}</strong>
    </div>
    <div class="det-metric val">
      <span>Valor Total</span>
      <strong>${brl2(ped.valorTotal)}</strong>
    </div>
    ${qtdUn > 0 ? `
    <div class="det-metric warn">
      <span>⚠ Atenção (UN)</span>
      <strong>${nf(qtdUn)} ${qtdUn === 1 ? 'item' : 'itens'}</strong>
    </div>` : ''}
  `;

  // Banner amarelo de Atenção
  const banner = $('#detAlertaUn');
  if (qtdUn > 0) {
    banner.style.display = 'flex';
    $('#detAlertaUnMsg').textContent = `Este pedido possui ${qtdUn} ${qtdUn === 1 ? 'produto marcado' : 'produtos marcados'} como Unidade (UN). Os itens abaixo estão destacados em amarelo com o triângulo de advertência.`;
    const btnF = $('#btnVerSoUnDet');
    btnF.classList.toggle('on', state.soUnDetalhe);
    btnF.textContent = state.soUnDetalhe ? 'Mostrar todos os itens' : `Ver só os ${qtdUn} em UN`;
  } else {
    banner.style.display = 'none';
    state.soUnDetalhe = false;
  }

  renderTabelaItensPedido(ped);
}

function renderTabelaItensPedido(ped) {
  const q = norm(state.buscaItens);
  let itens = (ped.itens || []).map((it, idx) => ({
    ...it,
    _idx: idx,
    _ehUn: isItemUn(it.cod),
    _unInfo: UNITS_MAP[String(it.cod || '').trim()] || null
  }));

  if (state.soUnDetalhe) itens = itens.filter(it => it._ehUn);
  if (q) {
    itens = itens.filter(it => norm(it.cod).includes(q) || norm(it.desc).includes(q));
  }

  if (state.sortCol) {
    const col = state.sortCol;
    const dir = state.sortAsc ? 1 : -1;
    itens.sort((a, b) => {
      if (col === 'cod') return (Number(a.cod) - Number(b.cod) || String(a.cod).localeCompare(String(b.cod))) * dir;
      if (col === 'desc') return String(a.desc).localeCompare(String(b.desc), 'pt-BR') * dir;
      if (col === 'un') return ((a._ehUn ? 1 : 0) - (b._ehUn ? 1 : 0)) * dir;
      return ((Number(a[col]) || 0) - (Number(b[col]) || 0)) * dir;
    });
  }

  const wrap = $('#tbPedidoItens');
  if (!itens.length) {
    wrap.innerHTML = '<div class="empty">Nenhum item encontrado com este filtro.</div>';
    return;
  }

  const totQtd = itens.reduce((s, it) => s + (Number(it.qtd) || 0), 0);
  const totVal = itens.reduce((s, it) => s + (Number(it.subtotal) || 0), 0);

  const thCls = k => (state.sortCol === k ? (state.sortAsc ? 'sorted asc' : 'sorted') : '');

  wrap.innerHTML = `
    <table>
      <thead>
        <tr>
          <th class="l ${thCls('cod')}" data-sort="cod">Código</th>
          <th class="l ${thCls('desc')}" data-sort="desc">Descrição do Produto</th>
          <th class="${thCls('un')}" data-sort="un">Tipo</th>
          <th class="${thCls('valor')}" data-sort="valor">Valor (CX / UN)</th>
          <th class="${thCls('qtd')}" data-sort="qtd">Qtd. Caixas / UN</th>
          <th class="${thCls('subtotal')}" data-sort="subtotal">Valor Total</th>
        </tr>
      </thead>
      <tbody>
        ${itens.map(it => {
          const ehUn = it._ehUn;
          const fatorTxt = it._unInfo && it._unInfo.fator_conversao ? ` · Fator ${nf(it._unInfo.fator_conversao)}` : '';
          return `
            <tr class="${ehUn ? 'row-un' : ''}">
              <td class="l">
                <span class="warn-tri-wrap">
                  ${ehUn ? WARN_TRI_SVG : ''}
                  <code>${esc(it.cod)}</code>
                </span>
              </td>
              <td class="l wrap">
                <span>${esc(it.desc)}</span>
                ${ehUn ? `<span class="un-inline-tag">⚠ Atenção · UN${esc(fatorTxt)}</span>` : ''}
                ${!it.encontrado ? `<span class="badge danger" style="margin-left:6px">Sem cadastro</span>` : ''}
              </td>
              <td>
                ${ehUn
                  ? `<span class="badge warn">${WARN_TRI_SVG} UN</span>`
                  : `<span class="badge info">CX</span>`}
              </td>
              <td><b>${brl2(it.valor)}</b></td>
              <td><b>${nf(it.qtd)}</b></td>
              <td style="color:${ehUn ? '#fde68a' : 'var(--green)'}"><b>${brl2(it.subtotal)}</b></td>
            </tr>
          `;
        }).join('')}
      </tbody>
      <tfoot>
        <tr>
          <td class="l" colspan="3">TOTAL (${nf(itens.length)} ${itens.length === 1 ? 'item' : 'itens'})</td>
          <td>—</td>
          <td>${nf(totQtd)}</td>
          <td style="color:var(--green)">${brl2(totVal)}</td>
        </tr>
      </tfoot>
    </table>
  `;

  wrap.querySelectorAll('th[data-sort]').forEach(th => {
    th.addEventListener('click', () => {
      const k = th.dataset.sort;
      if (state.sortCol === k) state.sortAsc = !state.sortAsc;
      else { state.sortCol = k; state.sortAsc = true; }
      renderTabelaItensPedido(ped);
    });
  });
}

/* ---------------- Renderização: Página Produtos em UN ---------------- */
function pedidosQueContemCodigo(cod) {
  const c = String(cod || '').trim();
  return (DATA.pedidos || []).filter(p => (p.itens || []).some(it => String(it.cod) === c));
}

function renderUnidades() {
  atualizarContadoresNav();
  const list = Object.values(UNITS_MAP);
  const q = norm(state.buscaListaUn);
  const filtrada = q
    ? list.filter(u => norm(u.cod_produto).includes(q) || norm(u.descricao).includes(q) || norm(u.observacao).includes(q))
    : list;

  $('#tagTotalUn').textContent = `${list.length} ${list.length === 1 ? 'código' : 'códigos'}`;
  const wrap = $('#tbUnidades');

  if (!filtrada.length) {
    wrap.innerHTML = `<div class="empty">
      <div style="font-size:26px">⚠</div>
      <div><b>${list.length ? 'Nenhum código encontrado na busca' : 'Nenhum produto marcado como UN ainda'}</b></div>
      <div class="muted" style="font-size:12.5px">Use o formulário ao lado para pesquisar um produto ou colar códigos que vêm em unidade (UN).</div>
    </div>`;
    return;
  }

  wrap.innerHTML = `
    <table>
      <thead>
        <tr>
          <th class="l">Código</th>
          <th class="l">Descrição</th>
          <th>Fator Conv.</th>
          <th>Nos Pedidos</th>
          <th>Ações</th>
        </tr>
      </thead>
      <tbody>
        ${filtrada.map(u => {
          const peds = pedidosQueContemCodigo(u.cod_produto);
          const desc = u.descricao || (DATA.catalogo && DATA.catalogo[u.cod_produto]) || '—';
          return `
            <tr class="row-un">
              <td class="l"><span class="warn-tri-wrap">${WARN_TRI_SVG} <code>${esc(u.cod_produto)}</code></span></td>
              <td class="l wrap">
                <div>${esc(desc)}</div>
                ${u.observacao ? `<small class="muted">${esc(u.observacao)}</small>` : ''}
              </td>
              <td>${u.fator_conversao ? `<span class="badge info">${nf(u.fator_conversao)} un/cx</span>` : '<span class="muted">A definir</span>'}</td>
              <td>
                ${peds.length
                  ? `<span class="badge warn">${peds.length} ${peds.length === 1 ? 'pedido' : 'pedidos'}</span>`
                  : '<span class="muted">0</span>'}
              </td>
              <td>
                <button type="button" class="btn-row-act btn-row-edit" data-un-edit="${esc(u.cod_produto)}">Editar</button>
                <button type="button" class="btn-row-act btn-row-del" data-un-del="${esc(u.cod_produto)}">Remover</button>
              </td>
            </tr>
          `;
        }).join('')}
      </tbody>
    </table>
  `;

  wrap.querySelectorAll('[data-un-edit]').forEach(b => {
    b.addEventListener('click', () => {
      const u = UNITS_MAP[b.dataset.unEdit];
      if (!u) return;
      $('#unCodigo').value = u.cod_produto;
      $('#unDesc').value = u.descricao || (DATA.catalogo && DATA.catalogo[u.cod_produto]) || '';
      $('#unFator').value = u.fator_conversao ?? '';
      $('#unObs').value = u.observacao || '';
      $('#unCodigo').focus();
    });
  });

  wrap.querySelectorAll('[data-un-del]').forEach(b => {
    b.addEventListener('click', async () => {
      const cod = b.dataset.unDel;
      if (!confirm(`Remover o código ${cod} da lista de produtos em UN?`)) return;
      try {
        await apiRemoverUnidade(cod);
        toast(`Código <b>${esc(cod)}</b> removido da lista de UN.`);
        renderUnidades();
      } catch (err) {
        toast('Erro: ' + esc(err.message));
      }
    });
  });
}

function setupBuscaCatalogoUn() {
  const inp = $('#unBuscaCatalogo');
  const drop = $('#unCatDrop');
  if (!inp || !drop) return;

  const buscar = () => {
    const q = norm(inp.value);
    if (!q || q.length < 2) {
      drop.classList.remove('open');
      drop.innerHTML = '';
      return;
    }
    const cat = DATA.catalogo || {};
    const hits = [];
    for (const cod in cat) {
      if (cod.toLowerCase().includes(q) || norm(cat[cod]).includes(q)) {
        hits.push([cod, cat[cod]]);
        if (hits.length >= 25) break;
      }
    }
    if (!hits.length) {
      drop.innerHTML = '<div class="cat-drop-item"><span class="muted">Nenhum produto encontrado no catálogo</span></div>';
      drop.classList.add('open');
      return;
    }
    drop.innerHTML = hits.map(([c, d]) => `
      <div class="cat-drop-item" data-cat-cod="${esc(c)}">
        <span class="cat-drop-cod">${esc(c)}</span>
        <span class="cat-drop-desc">${esc(d)}</span>
      </div>
    `).join('');
    drop.classList.add('open');
    drop.querySelectorAll('[data-cat-cod]').forEach(el => {
      el.addEventListener('click', () => {
        const c = el.dataset.catCod;
        $('#unCodigo').value = c;
        $('#unDesc').value = (DATA.catalogo && DATA.catalogo[c]) || '';
        inp.value = '';
        drop.classList.remove('open');
        $('#unFator').focus();
      });
    });
  };

  inp.addEventListener('input', buscar);
  document.addEventListener('click', e => {
    if (!e.target.closest('.cat-search-box')) drop.classList.remove('open');
  });

  // Autopreencher descrição ao digitar 1 código
  $('#unCodigo').addEventListener('input', () => {
    const val = ($('#unCodigo').value || '').trim();
    if (/^\d+$/.test(val) && DATA.catalogo && DATA.catalogo[val]) {
      $('#unDesc').value = DATA.catalogo[val];
    }
  });
}

/* ---------------- Renderização: Página Gerenciar Logins (ADM) ---------------- */
async function renderUsuarios() {
  if (!SESSION || !SESSION.is_admin) return;
  try {
    await apiListarUsuarios();
  } catch (err) {
    toast('Erro ao carregar logins: ' + esc(err.message));
  }
  const list = USERS_LIST || [];
  $('#tagTotalUsuarios').textContent = `${list.length} ${list.length === 1 ? 'usuário' : 'usuários'}`;

  const wrap = $('#tbUsuarios');
  wrap.innerHTML = `
    <table>
      <thead>
        <tr>
          <th class="l">Login</th>
          <th class="l">Identificação</th>
          <th>Status</th>
          <th>Último Acesso</th>
          <th>Ações</th>
        </tr>
      </thead>
      <tbody>
        ${list.map(u => `
          <tr>
            <td class="l">
              <b>${esc(u.login)}</b>
              ${u.is_admin ? `<span class="badge violet" style="margin-left:6px">★ ADM</span>` : ''}
            </td>
            <td class="l">${esc(u.nome || '—')}</td>
            <td>${u.ativo ? '<span class="badge ok">Ativo</span>' : '<span class="badge danger">Bloqueado</span>'}</td>
            <td class="muted">${esc(fmtDataHoraIso(u.ultimo_acesso))}</td>
            <td>
              ${u.is_admin
                ? '<span class="muted" style="font-size:11.5px">ADM Principal</span>'
                : `
                  <button type="button" class="btn-row-act btn-row-warn" data-usr-toggle="${esc(u.id)}">${u.ativo ? 'Bloquear' : 'Ativar'}</button>
                  <button type="button" class="btn-row-act btn-row-edit" data-usr-edit="${esc(u.id)}">Editar</button>
                  <button type="button" class="btn-row-act btn-row-del" data-usr-del="${esc(u.id)}">Excluir</button>
                `}
            </td>
          </tr>
        `).join('')}
      </tbody>
    </table>
  `;

  wrap.querySelectorAll('[data-usr-edit]').forEach(b => {
    b.addEventListener('click', () => {
      const u = list.find(x => x.id === b.dataset.usrEdit);
      if (!u) return;
      $('#usrEditId').value = u.id;
      $('#usrLogin').value = u.login;
      $('#usrNome').value = u.nome || '';
      $('#usrAtivo').checked = !!u.ativo;
      $('#admFormTitle').textContent = `Editar Login · ${u.login}`;
      $('#btnSalvarUsr').textContent = 'Salvar Alterações';
      $('#btnCancelarUsr').style.display = 'inline-block';
      $('#usrErr').style.display = 'none';
      $('#usrLogin').focus();
    });
  });

  wrap.querySelectorAll('[data-usr-toggle]').forEach(b => {
    b.addEventListener('click', async () => {
      const u = list.find(x => x.id === b.dataset.usrToggle);
      if (!u) return;
      try {
        await apiSalvarUsuario({ id: u.id, login: u.login, nome: u.nome, ativo: !u.ativo });
        toast(`Login <b>${esc(u.login)}</b> ${!u.ativo ? 'ativado' : 'bloqueado'}.`);
        renderUsuarios();
      } catch (err) {
        toast('Erro: ' + esc(err.message));
      }
    });
  });

  wrap.querySelectorAll('[data-usr-del]').forEach(b => {
    b.addEventListener('click', async () => {
      const u = list.find(x => x.id === b.dataset.usrDel);
      if (!u) return;
      if (!confirm(`Excluir permanentemente o login "${u.login}"?`)) return;
      try {
        await apiExcluirUsuario(u.id);
        toast(`Login <b>${esc(u.login)}</b> excluído.`);
        renderUsuarios();
      } catch (err) {
        toast('Erro: ' + esc(err.message));
      }
    });
  });
}

function resetFormUsuario() {
  $('#usrEditId').value = '';
  $('#usrLogin').value = '';
  $('#usrNome').value = '';
  $('#usrAtivo').checked = true;
  $('#admFormTitle').textContent = 'Criar Novo Login';
  $('#btnSalvarUsr').textContent = 'Criar Login';
  $('#btnCancelarUsr').style.display = 'none';
  $('#usrErr').style.display = 'none';
}

/* ---------------- Animação de Abertura & Fluxo de Login (Ritmo Argon) ---------------- */
function iniciarSplashELogin() {
  const overlay = $('#introOverlay');
  const stage = $('#introStage');
  const loginPanel = $('#loginPanel');
  const statusEl = $('#introStatus');
  const barFill = $('#introBarFill');
  const reduzido = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const mostrarLogin = (imediato = false) => {
    const abrir = () => {
      stage.classList.remove('show-loader', 'ready');
      stage.classList.add('show-login');
      loginPanel.style.display = 'block';
      overlay.classList.remove('hidden', 'out');
      overlay.style.display = 'flex';
      document.body.classList.add('intro-lock');
      setTimeout(() => { if ($('#loginNome')) $('#loginNome').focus(); }, 100);
    };
    if (imediato || reduzido) abrir();
    else setTimeout(abrir, 980);
  };

  const rodarCarregamentoEEntrar = async () => {
    loginPanel.style.display = 'none';
    stage.classList.remove('show-login', 'ready');

    // Reinicia animação da barra de progresso
    if (barFill) {
      barFill.style.animation = 'none';
      void barFill.offsetWidth;
      barFill.style.animation = '';
    }
    stage.classList.add('show-loader');
    if (statusEl) statusEl.textContent = 'Conectando base de pedidos...';

    // Carrega dados em paralelo enquanto a animação de carregamento Argon roda
    const cargaPromise = (async () => {
      await apiCarregarBaseNuvem();
      await apiCarregarUnidades();
      atualizarUIUsuario();
      atualizarContadoresNav();
      irPara('pedidos');
    })();

    const t1 = setTimeout(() => { if (statusEl) statusEl.textContent = 'Cruzando catálogo de produtos...'; }, 850);
    const t2 = setTimeout(() => { if (statusEl) statusEl.textContent = 'Verificando itens em unidade (UN)...'; }, 1650);

    const durTotal = reduzido ? 200 : 2550;
    await Promise.all([
      cargaPromise,
      new Promise(r => setTimeout(r, durTotal))
    ]);

    clearTimeout(t1);
    clearTimeout(t2);
    stage.classList.add('ready');
    if (statusEl) statusEl.textContent = `✔ Bem-vindo, ${SESSION.login}! Painel pronto`;

    setTimeout(() => {
      overlay.classList.add('out');
      document.body.classList.remove('intro-lock');
      document.body.classList.remove('intro-reveal');
      void document.body.offsetWidth;
      document.body.classList.add('intro-reveal');
      setTimeout(() => {
        overlay.classList.add('hidden');
        overlay.style.display = 'none';
      }, 520);
      setTimeout(() => {
        document.body.classList.remove('intro-reveal');
      }, 1500);
    }, reduzido ? 50 : 380);
  };

  // Submit do formulário de login (somente Nome)
  $('#loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    const loginVal = ($('#loginNome').value || '').trim();
    const errEl = $('#loginErr');
    const btn = $('#btnLoginSubmit');
    const txt = btn.querySelector('.btn-login-txt');
    errEl.style.display = 'none';
    btn.disabled = true;
    txt.textContent = 'Verificando acesso...';
    try {
      const user = await apiLogin(loginVal);
      SESSION = user;
      lsSet(LS_SESSION, { login: user.login });
      await rodarCarregamentoEEntrar();
    } catch (err) {
      errEl.textContent = err.message || 'Não foi possível entrar.';
      errEl.style.display = 'block';
    } finally {
      btn.disabled = false;
      txt.textContent = 'Entrar no Painel';
    }
  });

  // Logout
  const sair = () => {
    SESSION = null;
    state.pedidoSelId = null;
    try { localStorage.removeItem(LS_SESSION); } catch {}
    $('#loginNome').value = '';
    $('#loginErr').style.display = 'none';
    mostrarLogin(true);
  };
  $('#btnLogout').addEventListener('click', sair);
  $('#btnTopLogout').addEventListener('click', sair);

  // Verifica sessão salva
  const saved = lsGet(LS_SESSION, null);
  if (saved && saved.login) {
    apiLogin(saved.login)
      .then(user => {
        SESSION = user;
        rodarCarregamentoEEntrar();
      })
      .catch(() => {
        try { localStorage.removeItem(LS_SESSION); } catch {}
        mostrarLogin(false);
      });
  } else {
    mostrarLogin(false);
  }
}

/* ---------------- Eventos Gerais ---------------- */
function bindEventos() {
  // Relógio
  const tick = () => {
    const d = new Date();
    const el = $('#clock');
    if (el) el.textContent = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  };
  tick();
  setInterval(tick, 15000);

  // Menu mobile & navegação
  $('#btnMenu').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
  $('#brandHome').addEventListener('click', () => { state.pedidoSelId = null; irPara('pedidos'); });

  $$('.nav-item').forEach(a => {
    a.addEventListener('click', e => {
      e.preventDefault();
      if (a.dataset.page === 'pedidos') state.pedidoSelId = null;
      irPara(a.dataset.page);
    });
  });

  // Filtros de pedidos
  $('#buscaPedidos').addEventListener('input', e => { state.buscaPedidos = e.target.value; renderPedidos(); });
  $('#filtroIndustria').addEventListener('change', e => { state.filtroInd = e.target.value; renderPedidos(); });
  $('#btnFiltroUn').addEventListener('click', () => {
    state.soComUn = !state.soComUn;
    $('#btnFiltroUn').classList.toggle('on', state.soComUn);
    renderPedidos();
  });

  // Detalhe do pedido
  $('#btnVoltarPedidos').addEventListener('click', () => {
    state.pedidoSelId = null;
    renderPedidos();
  });
  $('#buscaItensPedido').addEventListener('input', e => {
    state.buscaItens = e.target.value;
    const ped = (DATA.pedidos || []).find(p => p.id === state.pedidoSelId);
    if (ped) renderTabelaItensPedido(ped);
  });
  $('#btnVerSoUnDet').addEventListener('click', () => {
    state.soUnDetalhe = !state.soUnDetalhe;
    const ped = (DATA.pedidos || []).find(p => p.id === state.pedidoSelId);
    if (ped) renderDetalhePedido(ped);
  });
  $('#btnIrUnidades').addEventListener('click', () => irPara('unidades'));

  // Aba Produtos em UN
  setupBuscaCatalogoUn();
  $('#buscaListaUn').addEventListener('input', e => { state.buscaListaUn = e.target.value; renderUnidades(); });
  $('#btnLimparUn').addEventListener('click', () => {
    $('#unCodigo').value = '';
    $('#unDesc').value = '';
    $('#unFator').value = '';
    $('#unObs').value = '';
    $('#unErr').style.display = 'none';
  });
  $('#formUnidade').addEventListener('submit', async e => {
    e.preventDefault();
    const errEl = $('#unErr');
    const btn = $('#btnSalvarUn');
    errEl.style.display = 'none';
    const raw = ($('#unCodigo').value || '').trim();
    const codigos = [...new Set(raw.split(/[\s,;]+/).map(x => x.trim()).filter(Boolean))];
    if (!codigos.length) {
      errEl.textContent = 'Informe pelo menos um código de produto.';
      errEl.style.display = 'block';
      return;
    }
    const descManual = codigos.length === 1 ? ($('#unDesc').value || '').trim() : '';
    const fator = $('#unFator').value;
    const obs = $('#unObs').value;
    btn.disabled = true;
    try {
      for (const c of codigos) {
        await apiSalvarUnidade(c, descManual, fator, obs);
      }
      toast(codigos.length === 1
        ? `⚠ Produto <b>${esc(codigos[0])}</b> marcado como Unidade (UN).`
        : `⚠ <b>${codigos.length} produtos</b> marcados como Unidade (UN).`);
      $('#unCodigo').value = '';
      $('#unDesc').value = '';
      $('#unFator').value = '';
      $('#unObs').value = '';
      renderUnidades();
    } catch (err) {
      errEl.textContent = err.message || 'Erro ao salvar código.';
      errEl.style.display = 'block';
    } finally {
      btn.disabled = false;
    }
  });

  // Aba Gerenciar Logins (ADM)
  $('#btnCancelarUsr').addEventListener('click', resetFormUsuario);
  $('#formUsuario').addEventListener('submit', async e => {
    e.preventDefault();
    const errEl = $('#usrErr');
    const btn = $('#btnSalvarUsr');
    errEl.style.display = 'none';
    btn.disabled = true;
    try {
      const id = $('#usrEditId').value || null;
      const login = ($('#usrLogin').value || '').trim();
      const nome = ($('#usrNome').value || '').trim();
      const ativo = $('#usrAtivo').checked;
      await apiSalvarUsuario({ id, login, nome, ativo });
      toast(id ? `Login <b>${esc(login)}</b> atualizado!` : `Login <b>${esc(login)}</b> criado com sucesso!`);
      resetFormUsuario();
      renderUsuarios();
    } catch (err) {
      errEl.textContent = err.message || 'Erro ao salvar login.';
      errEl.style.display = 'block';
    } finally {
      btn.disabled = false;
    }
  });

  // Copiar link
  $('#btnShare').addEventListener('click', async () => {
    const url = location.href.split('#')[0];
    try {
      await navigator.clipboard.writeText(url);
      toast('Link do painel copiado para a área de transferência!');
    } catch {
      toast('Link: <code>' + esc(url) + '</code>');
    }
  });

  // Botões "Atualizar Planilhas" (lê direto da pasta PEDIDOS INDUSTRIAS sem .bat!)
  if ($('#btnAtualizarPlanilhas')) {
    $('#btnAtualizarPlanilhas').addEventListener('click', () => executarAtualizacaoPlanilhas(false));
  }
  if ($('#btnTopAtualizar')) {
    $('#btnTopAtualizar').addEventListener('click', () => executarAtualizacaoPlanilhas(false));
  }
  if ($('#btnTrocarPasta')) {
    $('#btnTrocarPasta').addEventListener('click', () => executarAtualizacaoPlanilhas(true));
  }
  if ($('#inpPastaFallback')) {
    $('#inpPastaFallback').addEventListener('change', async e => {
      const files = [...(e.target.files || [])];
      if (!files.length) return;
      const btns = [$('#btnAtualizarPlanilhas'), $('#btnTopAtualizar')].filter(Boolean);
      btns.forEach(b => { b.disabled = true; b.classList.add('loading'); });
      try {
        await finalizarImportacaoArquivos(files);
      } catch (err) {
        toast('Erro ao ler planilhas: ' + esc(err.message || err));
      } finally {
        btns.forEach(b => { b.disabled = false; b.classList.remove('loading'); });
      }
    });
  }

  // Sincronizar da Nuvem (busca a versão mais recente do Supabase sem precisar dar F5)
  $('#btnRecarregar').addEventListener('click', async () => {
    const btn = $('#btnRecarregar');
    btn.disabled = true;
    try {
      await apiCarregarBaseNuvem();
      await apiCarregarUnidades();
      atualizarUIUsuario();
      atualizarContadoresNav();
      if (state.pagina === 'pedidos') renderPedidos();
      else if (state.pagina === 'unidades') renderUnidades();
      else if (state.pagina === 'usuarios') renderUsuarios();
      toast(`✔ Sincronizado com a nuvem! Base de <b>${esc(DATA.geradoEm || '—')}</b>.`);
    } catch (err) {
      toast('Erro ao sincronizar: ' + esc(err.message || err));
    } finally {
      btn.disabled = false;
    }
  });

  // Aviso de ativação do Supabase (caso ainda esteja em modo local)
  $('#btnCopiarSql').addEventListener('click', () => {
    toast('Abra o arquivo <code>C:\\Users\\comercial7\\argon-pedidos\\supabase\\setup-pedidos.sql</code>, cole no SQL Editor do Supabase e clique em <b>Run</b>.');
  });
}

function toast(msg, ms = 4200) {
  const t = $('#toast');
  if (!t) return;
  t.innerHTML = msg;
  t.classList.add('show');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove('show'), ms);
}

/* ---------------- Boot ---------------- */
bindEventos();
iniciarSplashELogin();
})();
