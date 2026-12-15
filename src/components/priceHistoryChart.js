// Monthly median-price line chart shared by the tracker's history modal and the /gpu/:id pages
import { fillMonthGaps } from '../utils/priceHistory.js';
import { loadChartJs } from '../utils/chartLoader.js';
import { getChartPalette } from '../utils/theme.js';

/**
 * Draws one point per month; months without recorded sales show as a gap in the line.
 * Returns a chartPromise resolving to the Chart instance (or null) and how many months had no data.
 */
export function drawPriceHistoryChart(canvas, gpu) {
  const { points, missingMonths } = fillMonthGaps(gpu.history);
  const labels = points.map(h => h.date);
  const data = points.map(h => h.price);
  const palette = getChartPalette();

  const chartPromise = loadChartJs().then(Chart => {
    if (!Chart) return null;
    if (!canvas || !document.contains(canvas)) return null;

    return new Chart(canvas, {
      type: 'line',
      data: {
        labels: labels,
        datasets: [{
          label: `${gpu.name} Median Price`,
          data: data,
          borderColor: palette.line,
          backgroundColor: palette.fill,
          fill: true,
          tension: 0.3,
          borderWidth: 2.5,
          pointBackgroundColor: palette.line,
          pointRadius: 4
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: palette.tooltipBg,
            titleColor: palette.tooltipTitle,
            bodyColor: palette.tooltipBodyHistory,
            borderColor: palette.tooltipBorder,
            borderWidth: 1,
            callbacks: {
              label: (context) => ` Median: $${context.parsed.y}`
            }
          }
        },
        scales: {
          x: {
            grid: { color: palette.grid },
            ticks: { color: palette.tick, font: { family: 'JetBrains Mono', size: 10 } }
          },
          y: {
            grid: { color: palette.grid },
            ticks: {
              color: palette.tick,
              font: { family: 'JetBrains Mono', size: 10 },
              callback: (val) => `$${val}`
            }
          }
        }
      }
    });
  }).catch(err => {
    console.error('Failed to draw price history chart:', err);
    return null;
  });

  return { chartPromise, missingMonths };
}
