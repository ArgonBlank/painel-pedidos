/* =====================================================================
   Leitor XLSX 100% nativo no navegador (ZIP + DecompressionStream + XML)
   Lê INPUT - PRODUTOS.xlsx e Pedido - Nº <num> - <INDUSTRIA>.xlsx
   sem precisar de servidor local nem .bat!
   ===================================================================== */
(() => {
'use strict';

async function inflateRaw(bytes) {
  if (typeof DecompressionStream !== 'undefined') {
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    writer.write(bytes);
    writer.close();
    const out = await new Response(ds.readable).arrayBuffer();
    return new Uint8Array(out);
  }
  throw new Error('Navegador sem suporte a DecompressionStream. Use Chrome ou Edge atualizado.');
}

async function unzipEntries(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  const view = new DataView(arrayBuffer);
  const dec = new TextDecoder('utf-8');

  // Localiza End of Central Directory (0x06054b50) a partir do fim do arquivo
  let eocd = -1;
  const minPos = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minPos; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Arquivo XLSX inválido (EOCD não encontrado).');

  const totalEntries = view.getUint16(eocd + 10, true);
  const cdOffset = view.getUint32(eocd + 16, true);

  const map = new Map();
  let ptr = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (view.getUint32(ptr, true) !== 0x02014b50) break;
    const method = view.getUint16(ptr + 10, true);
    const compSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localOff = view.getUint32(ptr + 42, true);
    const name = dec.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    ptr += 46 + nameLen + extraLen + commentLen;

    map.set(name, { method, compSize, localOff });
  }

  async function readText(name) {
    const entry = map.get(name);
    if (!entry) return null;
    const off = entry.localOff;
    if (view.getUint32(off, true) !== 0x04034b50) return null;
    const lNameLen = view.getUint16(off + 26, true);
    const lExtraLen = view.getUint16(off + 28, true);
    const dataStart = off + 30 + lNameLen + lExtraLen;
    const compSlice = bytes.subarray(dataStart, dataStart + entry.compSize);
    let raw;
    if (entry.method === 0) raw = compSlice;
    else if (entry.method === 8) raw = await inflateRaw(compSlice);
    else throw new Error('Método de compressão ZIP não suportado: ' + entry.method);
    return dec.decode(raw);
  }

  return { readText, has: name => map.has(name) };
}

function colIndex(cellRef) {
  let n = 0;
  for (let i = 0; i < cellRef.length; i++) {
    const c = cellRef.charCodeAt(i);
    if (c >= 65 && c <= 90) n = n * 26 + (c - 64);
    else if (c >= 97 && c <= 122) n = n * 26 + (c - 96);
    else break;
  }
  return n - 1;
}

function parseXml(str) {
  return new DOMParser().parseFromString(str, 'application/xml');
}

async function readXlsxFirstSheet(arrayBuffer) {
  const zip = await unzipEntries(arrayBuffer);

  // 1. Shared Strings
  const ss = [];
  const ssXml = await zip.readText('xl/sharedStrings.xml');
  if (ssXml) {
    const doc = parseXml(ssXml);
    const sis = doc.getElementsByTagName('si');
    for (let i = 0; i < sis.length; i++) {
      const ts = sis[i].getElementsByTagName('t');
      let txt = '';
      for (let j = 0; j < ts.length; j++) txt += ts[j].textContent || '';
      ss.push(txt);
    }
  }

  // 2. Relacionamentos + primeira aba
  let sheetPath = 'xl/worksheets/sheet1.xml';
  const relsXml = await zip.readText('xl/_rels/workbook.xml.rels');
  const wbXml = await zip.readText('xl/workbook.xml');
  if (relsXml && wbXml) {
    const relMap = {};
    const rDoc = parseXml(relsXml);
    const rels = rDoc.getElementsByTagName('Relationship');
    for (let i = 0; i < rels.length; i++) {
      const id = rels[i].getAttribute('Id');
      const target = rels[i].getAttribute('Target');
      if (id && target) relMap[id] = target;
    }
    const wDoc = parseXml(wbXml);
    const sheets = wDoc.getElementsByTagName('sheet');
    if (sheets.length > 0) {
      const rid = sheets[0].getAttribute('r:id') || sheets[0].getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
      if (rid && relMap[rid]) {
        const t = relMap[rid];
        sheetPath = t.startsWith('/') ? t.slice(1) : 'xl/' + t;
      }
    }
  }

  const shXml = await zip.readText(sheetPath);
  if (!shXml) return [];

  const shDoc = parseXml(shXml);
  const rowEls = shDoc.getElementsByTagName('row');
  const rows = [];

  for (let i = 0; i < rowEls.length; i++) {
    const cells = rowEls[i].getElementsByTagName('c');
    const rowArr = [];
    let curCol = -1;
    for (let j = 0; j < cells.length; j++) {
      const c = cells[j];
      const rAttr = c.getAttribute('r');
      const tAttr = c.getAttribute('t');
      curCol = rAttr ? colIndex(rAttr) : curCol + 1;
      let val = '';
      if (tAttr === 'inlineStr') {
        const ts = c.getElementsByTagName('t');
        for (let k = 0; k < ts.length; k++) val += ts[k].textContent || '';
      } else {
        const vEl = c.getElementsByTagName('v')[0];
        if (vEl) {
          val = vEl.textContent || '';
          if (tAttr === 's') {
            const idx = parseInt(val, 10);
            if (!isNaN(idx) && idx >= 0 && idx < ss.length) val = ss[idx];
          }
        }
      }
      rowArr[curCol] = val;
    }
    rows.push(rowArr);
  }
  return rows;
}

function norm(s) {
  return String(s ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
}

function cleanId(s) {
  let t = String(s ?? '').trim();
  if (!t || t === '(Null)' || t === '(null)' || t === '-') return '';
  if (t.includes('.')) {
    const n = Number(t);
    if (!isNaN(n) && Math.abs(n - Math.round(n)) < 1e-9) return String(Math.round(n));
  }
  return t;
}

function cleanText(s) {
  const t = String(s ?? '').trim();
  if (!t || t === '(Null)' || t === '(null)') return '';
  return t.replace(/\s+/g, ' ');
}

function parseNum(s) {
  let t = String(s ?? '').trim().replace(/R\$/gi, '').replace(/\s+/g, '');
  if (!t) return 0;
  // Se tiver vírgula como decimal (formato BR: 1.234,56)
  if (t.includes(',') && (!t.includes('.') || t.lastIndexOf(',') > t.lastIndexOf('.'))) {
    t = t.replace(/\./g, '').replace(',', '.');
  }
  const n = Number(t);
  return isNaN(n) ? 0 : n;
}

function r2(v) { return Math.round(v * 100) / 100; }

function findCol(hdrRow, patterns) {
  if (!hdrRow) return -1;
  for (const p of patterns) {
    const np = norm(p);
    for (let i = 0; i < hdrRow.length; i++) if (norm(hdrRow[i]) === np) return i;
  }
  for (const p of patterns) {
    const np = norm(p);
    for (let i = 0; i < hdrRow.length; i++) if (norm(hdrRow[i]).includes(np)) return i;
  }
  return -1;
}

function fmtDateBr(dt) {
  const d = dt instanceof Date && !isNaN(dt.getTime()) ? dt : new Date();
  const pad = n => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function fmtDateIso(dt) {
  const d = dt instanceof Date && !isNaN(dt.getTime()) ? dt : new Date();
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/**
 * Processa um array de objetos { name, lastModified, arrayBuffer: () => Promise<ArrayBuffer> }
 * mantendo o catálogo existente caso INPUT - PRODUTOS.xlsx não esteja no lote.
 */
async function processarPlanilhas(arquivos, catalogoAtual = {}) {
  const validos = arquivos.filter(f => {
    const fn = f.name || '';
    return /\.xlsx$/i.test(fn) && !fn.startsWith('~$');
  });

  let prodFile = null;
  const pedidoFiles = [];
  for (const f of validos) {
    const n = norm(f.name);
    if (n.includes('produto') && (n.includes('input') || n.includes('imnput') || !n.startsWith('pedido'))) {
      if (!prodFile) prodFile = f;
    } else if (n.startsWith('pedido')) {
      pedidoFiles.push(f);
    }
  }

  const catalogo = Object.assign({}, catalogoAtual || {});
  const prodMeta = {};
  let leuCatalogo = false;

  if (prodFile) {
    const buf = await prodFile.arrayBuffer();
    const rows = await readXlsxFirstSheet(buf);
    if (rows.length >= 2) {
      let cCod = findCol(rows[0], ['codigo produto', 'cod produto', 'codigo']);
      let cDesc = findCol(rows[0], ['descricao produto', 'descricao', 'produto']);
      const cDep = findCol(rows[0], ['departamento']);
      if (cCod < 0) cCod = 0;
      if (cDesc < 0) cDesc = 1;
      for (let i = 1; i < rows.length; i++) {
        const cod = cleanId(rows[i][cCod]);
        if (!cod) continue;
        const desc = cleanText(rows[i][cDesc]).replace(/^\d+\s*-\s*/, '').trim();
        catalogo[cod] = desc;
        if (cDep >= 0) prodMeta[cod] = cleanText(rows[i][cDep]);
      }
      leuCatalogo = true;
    }
  }

  const rxNome = /^pedido\s*[-–]\s*(?:n[º°o\.]*\s*)?([^-–]+?)\s*[-–]\s*(.+)$/i;
  const rxSimples = /^pedido\s*[-–]\s*(?:n[º°o\.]*\s*)?(.+)$/i;
  const pedidos = [];

  for (const pf of pedidoFiles) {
    const baseName = pf.name.replace(/\.xlsx$/i, '').trim();
    let numero = '';
    let industria = '';
    const m = baseName.match(rxNome);
    if (m) {
      numero = m[1].trim();
      industria = m[2].trim();
    } else {
      const m2 = baseName.match(rxSimples);
      numero = m2 ? m2[1].trim() : baseName;
      industria = 'INDÚSTRIA NÃO INFORMADA';
    }

    const buf = await pf.arrayBuffer();
    const rows = await readXlsxFirstSheet(buf);
    const itens = [];
    let totalCaixas = 0;
    let valorTotal = 0;
    let naoEncontrados = 0;

    for (let r = 0; r < rows.length; r++) {
      const row = rows[r] || [];
      const codRaw = cleanId(row[0]);
      if (!codRaw) continue;
      const codNorm = norm(codRaw);
      if (r === 0 && (codNorm.includes('cod') || codNorm.includes('prod') || codNorm.includes('item'))) continue;
      if (codNorm === 'total' || codNorm === 'subtotal' || codNorm === 'geral') continue;

      const valor = r2(parseNum(row[1]));
      const qtd = Math.round(parseNum(row[2]) * 10000) / 10000;
      if (valor === 0 && qtd === 0 && !/^\d+$/.test(codRaw)) continue;

      let desc = catalogo[codRaw] || '';
      const encontrado = !!desc;
      if (!encontrado) {
        desc = 'Produto não encontrado no catálogo';
        naoEncontrados++;
      }

      const sub = r2(valor * qtd);
      totalCaixas += qtd;
      valorTotal = r2(valorTotal + sub);

      const item = { cod: codRaw, desc, encontrado, valor, qtd, subtotal: sub };
      if (prodMeta[codRaw]) item.dep = prodMeta[codRaw];
      itens.push(item);
    }

    const dtMod = pf.lastModified ? new Date(pf.lastModified) : new Date();
    pedidos.push({
      id: `${numero}-${norm(industria).replace(/[^a-z0-9]+/g, '-')}`,
      numero,
      industria,
      arquivo: pf.name,
      atualizadoEm: fmtDateBr(dtMod),
      atualizadoIso: fmtDateIso(dtMod),
      qtdItens: itens.length,
      qtdCaixas: r2(totalCaixas),
      valorTotal: r2(valorTotal),
      naoEncontrados,
      itens
    });
  }

  pedidos.sort((a, b) => String(b.atualizadoIso).localeCompare(String(a.atualizadoIso)));

  const agora = new Date();
  return {
    versao: 1,
    geradoEm: fmtDateBr(agora),
    geradoIso: fmtDateIso(agora),
    totalPedidos: pedidos.length,
    totalProdutosCatalogo: Object.keys(catalogo).length,
    leuCatalogo,
    pedidos,
    catalogo
  };
}

window.ARGON_XLSX = { readXlsxFirstSheet, processarPlanilhas };
})();
