const INDICATORS = {
    'SP.POP.TOTL': { name: 'Total Population', cat: 'Population' },
    'NY.GDP.MKTP.CD': { name: 'GDP (Current US$)', cat: 'Economy' },
    'NY.GDP.PCAP.CD': { name: 'GDP Per Capita', cat: 'Economy' },
    'SL.UEM.TOTL.ZS': { name: 'Unemployment Rate', cat: 'Employment' },
    'FP.CPI.TOTL.ZG': { name: 'Inflation Rate', cat: 'Inflation' },
    'SP.DYN.LE00.IN': { name: 'Life Expectancy', cat: 'Health' },
    'SP.DYN.IMRT.IN': { name: 'Infant Mortality', cat: 'Health' },
    'SE.SEC.ENRR': { name: 'School Enrollment', cat: 'Education' },
    'EN.ATM.CO2E.PC': { name: 'CO₂ per Capita', cat: 'Environment' },
    'EG.ELC.ACCS.ZS': { name: 'Electricity Access', cat: 'Development' }
};

window.addEventListener('DOMContentLoaded', loadCountries);
document.getElementById('searchBtn').addEventListener('click', updateDashboard);

async function loadCountries() {
    toggleLoading(true);
    try {
        const res = await fetch('https://api.worldbank.org/v2/country?per_page=500&format=json');
        const data = await res.json();

        if (!Array.isArray(data) || data.length < 2) {
            throw new Error('Unexpected countries response from World Bank API');
        }

        const countriesList = data[1];
        const select = document.getElementById('countrySelect');
        select.innerHTML = '';

        const actualCountries = countriesList.filter(c => c && c.capitalCity && c.iso2Code && c.name);
        actualCountries.sort((a, b) => a.name.localeCompare(b.name));

        actualCountries.forEach(c => {
            const opt = new Option(c.name, c.iso2Code);
            if (c.iso2Code === 'ZA') opt.selected = true;
            select.add(opt);
        });

        await updateDashboard();
    } catch (err) {
        console.error(err);
        alert('Error loading dynamic countries lookup list.');
    } finally {
        toggleLoading(false);
    }
}

async function updateDashboard() {
    const selectedCountry = document.getElementById('countrySelect').value;
    const focusInd = document.getElementById('indicatorSelect').value;
    const start = parseInt(document.getElementById('startYear').value, 10);
    const end = parseInt(document.getElementById('endYear').value, 10);

    if (!selectedCountry) return alert('Please select a country.');
    toggleLoading(true);

    try {
        let chartDataCollection = [];
        let tableRows = '';
        let globalMinY = Infinity, globalMaxY = -Infinity;

        // Fetch timeline metrics for the selected country
        const url = `https://api.worldbank.org/v2/country/${selectedCountry}/indicator/${focusInd}?date=${start}:${end}&format=json&per_page=100`;
        const res = await fetch(url);
        if (!res.ok) throw new Error(`World Bank timeline response ${res.status}`);
        const rawData = await res.json();
        const dataTimeline = Array.isArray(rawData) && rawData.length >= 2 ? rawData[1] : null;

        if (dataTimeline && dataTimeline.length > 0) {
            const points = dataTimeline.filter(i => i.value !== null).reverse();

            if (points.length > 0) {
                const countryName = points[0].country.value;
                const traceData = [];

                points.forEach(i => {
                    const yr = parseInt(i.date, 10);
                    const val = parseFloat(i.value);
                    traceData.push({ x: yr, y: val });

                    if (val < globalMinY) globalMinY = val;
                    if (val > globalMaxY) globalMaxY = val;

                    tableRows += `<tr>
                        <td>${countryName}</td>
                        <td class="text-center">${yr}</td>
                        <td class="text-right">${val.toLocaleString()}</td>
                    </tr>`;
                });

                chartDataCollection.push({ label: countryName, points: traceData });
            }
        }

        // Render Summary Cards Grid
        let cardsHTML = '';
        for (const [code, details] of Object.entries(INDICATORS)) {
            const cardRes = await fetch(`https://api.worldbank.org/v2/country/${selectedCountry}/indicator/${code}?date=2018:2025&format=json&per_page=100`);
            if (!cardRes.ok) throw new Error(`World Bank cards response ${cardRes.status}`);
            const cardRawData = await cardRes.json();
            const dataCards = Array.isArray(cardRawData) && cardRawData.length >= 2 ? cardRawData[1] : null;
            
            const latest = dataCards ? dataCards.find(i => i.value !== null) : null;

            cardsHTML += `
                <div class="metric-card">
                    <span class="card-tag">${details.cat}</span>
                    <h4 class="card-title">${details.name}</h4>
                    <p class="card-value">${latest ? Number(latest.value).toLocaleString(undefined, {maximumFractionDigits: 1}) : 'N/A'}</p>
                    <p class="card-year">${latest ? latest.date : ''}</p>
                </div>`;
        }

        document.getElementById('cardsGrid').innerHTML = cardsHTML;
        document.getElementById('tableBody').innerHTML = tableRows || '<tr><td colspan="3">No records found.</td></tr>';
        
        // Draw native HTML5 canvas graph lines
        drawNativeChart(chartDataCollection, start, end, globalMinY, globalMaxY);

    } catch (err) {
        console.error('Timeline parameters error:', err);
        alert(`Error downloading timeline parameters: ${err.message}`);
    } finally {
        toggleLoading(false);
    }
}

/**
 * Pure JavaScript HTML5 Canvas Line Renderer Engine
 * Draws graphs dynamically without any third-party frameworks
 */
function drawNativeChart(datasets, minX, maxX, minY, maxY) {
    const canvas = document.getElementById('trendsChart');
    const ctx = canvas.getContext('2d');
    
    // Auto-adjust scale pixel ratios for crisp screens
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * window.devicePixelRatio;
    canvas.height = rect.height * window.devicePixelRatio;
    ctx.scale(window.devicePixelRatio, window.devicePixelRatio);

    const width = rect.width;
    const height = rect.height;
    ctx.clearRect(0, 0, width, height);

    if (datasets.length === 0) return;

    // Layout Padding Buffers
    const paddingLeft = 65, paddingRight = 20, paddingTop = 20, paddingBottom = 40;
    const graphWidth = width - paddingLeft - paddingRight;
    const graphHeight = height - paddingTop - paddingBottom;

    // Buffer scaling values slightly so metrics don't hit the border edges
    if (minY === maxY) { minY -= 1; maxY += 1; }
    const yBuffer = (maxY - minY) * 0.05;
    minY -= yBuffer; maxY += yBuffer;

    // Draw background reference grid rules
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.fillStyle = '#64748b';
    ctx.font = '10px sans-serif';

    // 4 Y-Axis Horizontal Lines
    for (let i = 0; i <= 4; i++) {
        const ratio = i / 4;
        const currentYVal = minY + (maxY - minY) * ratio;
        const pixelY = height - paddingBottom - (ratio * graphHeight);
        
        ctx.beginPath();
        ctx.moveTo(paddingLeft, pixelY);
        ctx.lineTo(width - paddingRight, pixelY);
        ctx.stroke();

        ctx.fillText(currentYVal.toExponential(1), 5, pixelY + 3);
    }

    // Colors Array mapped to multi-country graph traces
    const colors = ['#2563eb', '#dc2626', '#16a34a', '#ca8a04', '#9333ea'];

    // Map out and render trend lines
    datasets.forEach((dataset, datasetIdx) => {
        ctx.strokeStyle = colors[datasetIdx % colors.length];
        ctx.lineWidth = 2.5;
        ctx.beginPath();

        dataset.points.forEach((pt, ptIdx) => {
            const xRatio = (pt.x - minX) / (maxX - minX);
            const yRatio = (pt.y - minY) / (maxY - minY);

            const pixelX = paddingLeft + (xRatio * graphWidth);
            const pixelY = height - paddingBottom - (yRatio * graphHeight);

            if (ptIdx === 0) ctx.moveTo(pixelX, pixelY);
            else ctx.lineTo(pixelX, pixelY);
        });
        ctx.stroke();

        // Draw Year Ticks under the bottom axis using data points from the first selection
        if (datasetIdx === 0) {
            ctx.fillStyle = '#64748b';
            dataset.points.forEach((pt, ptIdx) => {
                if (ptIdx % Math.ceil(dataset.points.length / 5) === 0 || ptIdx === dataset.points.length - 1) {
                    const xRatio = (pt.x - minX) / (maxX - minX);
                    const pixelX = paddingLeft + (xRatio * graphWidth);
                    ctx.fillText(pt.x, pixelX - 10, height - 15);
                }
            });
        }
    });
}

function toggleLoading(status) {
    document.getElementById('loadingState').classList.toggle('hidden', !status);
    document.getElementById('dashboardContent').classList.toggle('dimmed', status);
}
