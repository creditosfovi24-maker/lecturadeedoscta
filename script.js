import * as pdfjsLib from 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.7.76/pdf.min.mjs';

pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.7.76/pdf.worker.min.mjs';

const nombreInput = document.getElementById('nombre');
const tipoPersonaSelect = document.getElementById('tipoPersona');
const uploadsContainer = document.getElementById('uploads');
const instrucciones = document.getElementById('instrucciones');
const procesarBtn = document.getElementById('procesarBtn');
const resultadosCard = document.getElementById('resultadosCard');
const resumenMensual = document.getElementById('resumenMensual');
const resumenFinal = document.getElementById('resumenFinal');

const EXCLUDED_PHRASES = ['traspaso entre cuentas propias', 'prestamo'];

const normalizeText = (text) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

const getExpectedStatements = () =>
  tipoPersonaSelect.value === 'independiente' ? 6 : 3;

function renderUploadInputs() {
  const total = getExpectedStatements();
  instrucciones.textContent = `Debes cargar ${total} estados de cuenta en PDF (uno por mes/periodo).`;
  uploadsContainer.innerHTML = '';

  for (let i = 1; i <= total; i += 1) {
    const row = document.createElement('div');
    row.className = 'upload-item';
    row.innerHTML = `
      <strong>Mes ${i}</strong>
      <input type="file" accept="application/pdf" data-month="${i}" />
      <small>Solo PDF. Puedes cargar archivos de varias páginas.</small>
    `;
    uploadsContainer.appendChild(row);
  }
}

async function extractTextLinesFromPdf(file) {
  const buffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
  const lines = [];

  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const textContent = await page.getTextContent();

    const sorted = [...textContent.items].sort((a, b) => {
      const yA = a.transform[5] ?? 0;
      const yB = b.transform[5] ?? 0;
      if (Math.abs(yA - yB) <= 2) {
        const xA = a.transform[4] ?? 0;
        const xB = b.transform[4] ?? 0;
        return xA - xB;
      }
      return yB - yA;
    });

    let currentY = null;
    let currentLine = [];

    for (const item of sorted) {
      const str = (item.str || '').trim();
      if (!str) continue;

      const y = item.transform[5] ?? 0;
      if (currentY === null || Math.abs(y - currentY) <= 2) {
        currentY = y;
        currentLine.push(str);
      } else {
        lines.push(currentLine.join(' ').replace(/\s+/g, ' ').trim());
        currentLine = [str];
        currentY = y;
      }
    }

    if (currentLine.length) {
      lines.push(currentLine.join(' ').replace(/\s+/g, ' ').trim());
    }
  }

  return lines;
}

function parseAmountFromLine(line) {
  const matches = line.match(/[-+]?\$?\s?\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{2})|[-+]?\$?\s?\d+(?:[.,]\d{2})/g);
  if (!matches?.length) return null;

  const candidate = matches[matches.length - 1]
    .replace(/\$/g, '')
    .replace(/\s+/g, '')
    .trim();

  const normalized = candidate.includes(',') && candidate.includes('.')
    ? candidate.replace(/,/g, '')
    : candidate.replace(/,/g, '.');

  const amount = Number.parseFloat(normalized);
  return Number.isFinite(amount) ? Math.abs(amount) : null;
}

function shouldCountLineAsIncome(line) {
  const normalized = normalizeText(line);

  const hasIncomeKeyword = ['deposito', 'abono', 'ingreso'].some((word) => normalized.includes(word));
  if (!hasIncomeKeyword) return false;

  const containsExcludedPhrase = EXCLUDED_PHRASES.some((phrase) => normalized.includes(phrase));
  if (containsExcludedPhrase) return false;

  return true;
}

async function processStatement(file) {
  const lines = await extractTextLinesFromPdf(file);
  let total = 0;
  let count = 0;

  for (const line of lines) {
    if (!shouldCountLineAsIncome(line)) continue;

    const amount = parseAmountFromLine(line);
    if (!amount || amount <= 0) continue;

    total += amount;
    count += 1;
  }

  return { total, count };
}

function formatCurrency(value) {
  return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(value);
}

async function handleProcess() {
  const nombre = nombreInput.value.trim();
  if (!nombre) {
    alert('Por favor, ingresa tu nombre.');
    return;
  }

  const inputs = uploadsContainer.querySelectorAll('input[type="file"]');
  const files = Array.from(inputs).map((input) => input.files?.[0] || null);

  if (files.some((f) => !f)) {
    alert('Debes cargar todos los estados de cuenta requeridos.');
    return;
  }

  procesarBtn.disabled = true;
  procesarBtn.textContent = 'Procesando...';

  try {
    const monthlyResults = [];

    for (let i = 0; i < files.length; i += 1) {
      const result = await processStatement(files[i]);
      monthlyResults.push({ month: i + 1, ...result });
    }

    const overallTotal = monthlyResults.reduce((sum, item) => sum + item.total, 0);
    const average = overallTotal / monthlyResults.length;

    resumenMensual.innerHTML = `
      <p><strong>${nombre}</strong> (${tipoPersonaSelect.value})</p>
      <table class="table">
        <thead>
          <tr>
            <th>Mes/Periodo</th>
            <th>Depósitos válidos detectados</th>
            <th>Total de ingresos válidos</th>
          </tr>
        </thead>
        <tbody>
          ${monthlyResults
            .map(
              (item) => `
            <tr>
              <td>Mes ${item.month}</td>
              <td>${item.count}</td>
              <td>${formatCurrency(item.total)}</td>
            </tr>
          `,
            )
            .join('')}
        </tbody>
      </table>
    `;

    resumenFinal.innerHTML = `
      <p><strong>Total acumulado (${monthlyResults.length} meses):</strong> ${formatCurrency(overallTotal)}</p>
      <p class="success"><strong>Promedio mensual de ingresos:</strong> ${formatCurrency(average)}</p>
      <p>Se excluyeron automáticamente depósitos cuyo concepto contiene "Traspaso entre cuentas propias" o "préstamo" (sin importar mayúsculas/minúsculas).</p>
    `;

    resultadosCard.hidden = false;
  } catch (error) {
    console.error(error);
    resumenMensual.innerHTML = '<p class="error">No se pudieron procesar los PDFs. Verifica el formato de los archivos.</p>';
    resumenFinal.innerHTML = '';
    resultadosCard.hidden = false;
  } finally {
    procesarBtn.disabled = false;
    procesarBtn.textContent = 'Procesar ingresos';
  }
}

tipoPersonaSelect.addEventListener('change', renderUploadInputs);
procesarBtn.addEventListener('click', handleProcess);
renderUploadInputs();
