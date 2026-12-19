const PDFDocument = require('pdfkit');

class ReportService {

    generateReport(stats, res) {
        const doc = new PDFDocument({ margin: 50, size: 'A4' });

        // Set response headers for PDF download
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename=SessionReport_${stats.sessionId}.pdf`);

        doc.pipe(res);

        // --- Branding / Header ---
        doc.fontSize(24).fillColor('#000000').text('Session Statistics Report', { align: 'center' });
        doc.moveDown(0.5);
        doc.fontSize(10).fillColor('#666666').text(`Generated on: ${new Date().toLocaleString()}`, { align: 'center' });
        // --- Session Overview ---
        doc.moveDown(2); // Ensure spacing
        const overviewY = doc.y;

        doc.rect(50, overviewY, 495, 95).fill('#f5f5f5').stroke();
        doc.fillColor('#000000'); // Reset black

        const startY = overviewY + 15; // Start text INSIDE the box
        doc.fontSize(14).font('Helvetica-Bold').text('Session Overview', 60, startY);
        doc.fontSize(10).font('Helvetica').text(`Session ID: ${stats.sessionId}`, 60, startY + 23, { width: 470 });
        doc.text(`Duration: ${this._calculateDuration(stats.startTime, stats.endTime)}`, 60, startY + 42);
        doc.text(`Total Users: ${stats.totalUsers}`, 60, startY + 58);
        doc.text(`Active Speakers: ${stats.activeUsers} (${stats.participationRate}%)`, 300, startY + 58);

        doc.y = overviewY + 95;
        doc.x = 50;

        doc.moveDown(2);

        // --- Smart Analysis (The "Algorithm") ---
        doc.fontSize(16).font('Helvetica-Bold').text('Key Insights & Analysis');
        doc.moveDown(0.5);

        const insights = this._generateInsights(stats);

        insights.forEach(insight => {
            const iy = doc.y;
            const color = insight.type === 'positive' ? '#22c55e' : (insight.type === 'negative' ? '#ef4444' : '#3b82f6');

            doc.fontSize(10).font('Helvetica'); // Measure with correct font
            const descHeight = doc.heightOfString(insight.description, { width: 430 });
            const totalHeight = Math.max(30, descHeight + 20);

            doc.rect(50, iy, 3, totalHeight).fill(color); // Dynamic Indicator strip
            doc.fillColor('#333333').fontSize(11).font('Helvetica-Bold').text(insight.title, 60, iy);
            doc.fontSize(10).font('Helvetica').fillColor('#666666').text(insight.description, 60, iy + 14, { width: 430 });

            doc.y = iy + totalHeight + 10; // Consistent spacing
        });

        doc.moveDown(2);

        // --- Student Performance Table ---
        if (doc.y + 80 > 750) doc.addPage();
        doc.x = 50;
        doc.fillColor('#000000').fontSize(16).font('Helvetica-Bold').text('Student Performance Matrix');
        doc.moveDown(1);

        // Table Headers
        const tableTop = doc.y;
        this._drawTableRow(doc, tableTop, ['Name', 'Email', 'Speaks', 'Duration', 'Score'], true);

        let y = tableTop + 25;
        stats.studentPerformance.forEach((student, i) => {
            // Break only when another row exists, avoiding an empty header page.
            if (y > 750) {
                doc.addPage();
                this._drawTableRow(doc, 50, ['Name', 'Email', 'Speaks', 'Duration', 'Score'], true);
                y = 75;
            }
            // Background row striping
            if (i % 2 === 0) {
                doc.rect(50, y - 5, 495, 20).fill('#fafafa').stroke();
                doc.fillColor('#000000'); // reset
            }

            this._drawTableRow(doc, y, [
                student.name || 'Unknown',
                student.email || '-',
                student.speakCount.toString(),
                `${student.totalDuration}s`,
                student.engagementScore.toString()
            ]);
            y += 20;
        });



        // Call System Health Section
        doc.addPage();
        this._drawSystemHealth(doc, stats);

        doc.end();
    } // End of generateReport

    _drawSystemHealth(doc, stats) {
        doc.fillColor('#000000').fontSize(16).font('Helvetica-Bold').text('System Health Analysis');
        const headerY = doc.y;
        doc.rect(50, headerY + 5, 495, 2).fill('#f0f0f0');
        doc.y = headerY + 20;

        const techInsights = this._generateTechInsights(stats);

        const cardsY = doc.y;
        const latency = this._measurement(stats.avgAudioLatency);
        const jitter = this._measurement(stats.maxJitter);
        this._drawMetricCard(doc, 50, cardsY, 'Avg Audio RTT', latency === null ? 'N/A' : latency + ' ms',
            latency === null ? 'neutral' : latency > 150 ? 'bad' : 'good');
        this._drawMetricCard(doc, 220, cardsY, 'Max Jitter', jitter === null ? 'N/A' : jitter + ' ms',
            jitter === null ? 'neutral' : jitter > 30 ? 'bad' : 'good');
        this._drawMetricCard(doc, 390, cardsY, 'Stream Stability', this._calculateStability(stats), 'neutral');

        doc.y = cardsY + 80 + 30; // Move past cards
        doc.x = 50;

        doc.fontSize(14).font('Helvetica-Bold').text('Technical Observations');
        doc.moveDown(0.5);

        techInsights.forEach(insight => {
            const iy = doc.y;
            const color = insight.type === 'positive' ? '#22c55e' : (insight.type === 'negative' ? '#ef4444' : '#3b82f6');

            doc.fontSize(10).font('Helvetica');
            const descHeight = doc.heightOfString(insight.description, { width: 430 });
            const totalHeight = Math.max(30, descHeight + 20);

            doc.rect(50, iy, 3, totalHeight).fill(color);
            doc.fillColor('#333333').fontSize(11).font('Helvetica-Bold').text(insight.title, 60, iy);
            doc.fontSize(10).font('Helvetica').fillColor('#666666').text(insight.description, 60, iy + 14, { width: 430 });

            doc.y = iy + totalHeight + 10;
        });
    }

    _drawMetricCard(doc, x, y, title, value, type) {
        doc.rect(x, y, 150, 80).fill('#fafafa').stroke('#e5e5e5');
        const color = type === 'good' ? '#22c55e' : (type === 'bad' ? '#ef4444' : '#000000');
        doc.fillColor('#666666').fontSize(10).font('Helvetica').text(title, x + 15, y + 15);
        doc.fillColor(color).fontSize(20).font('Helvetica-Bold').text(value, x + 15, y + 35);
    }

    _generateTechInsights(stats) {
        const insights = [];
        const avgLat = this._measurement(stats.avgAudioLatency);
        const maxJitter = this._measurement(stats.maxJitter);

        if (avgLat === null) insights.push({ type: 'neutral', title: 'Audio RTT unavailable', description: 'No audio round-trip time samples were recorded.' });
        else if (avgLat < 50) insights.push({ type: 'positive', title: 'Low Latency', description: `Average audio round-trip time was ${avgLat} ms.` });
        else if (avgLat > 150) insights.push({ type: 'negative', title: 'High Latency', description: `Network lag detected (${avgLat}ms avg). This may affect PTT responsiveness.` });
        else insights.push({ type: 'neutral', title: 'Stable Network', description: `Latency is within acceptable limits (${avgLat}ms).` });

        if (maxJitter === null) insights.push({ type: 'neutral', title: 'Jitter unavailable', description: 'No audio jitter samples were recorded.' });
        else if (maxJitter > 30) insights.push({ type: 'negative', title: 'Audio Instability', description: `Peak jitter reached ${maxJitter} ms. Speech may have sounded uneven.` });
        else insights.push({ type: 'positive', title: 'Low Jitter', description: `Peak jitter stayed at or below 30 ms (${maxJitter} ms).` });

        return insights;
    }

    _measurement(value) {
        if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
        const number = Number(value);
        return Number.isFinite(number) && number >= 0 ? number : null;
    }

    _calculateStability(stats) {
        const lat = this._measurement(stats.avgAudioLatency);
        const jit = this._measurement(stats.maxJitter);
        if (lat === null || jit === null) return 'N/A';
        if (lat < 100 && jit <= 30) return 'High';
        if (lat < 200 && jit < 60) return 'Medium';
        return 'Low';
    }
    _drawTableRow(doc, y, columns, isHeader = false) {
        doc.fontSize(10);
        if (isHeader) doc.font('Helvetica-Bold');
        else doc.font('Helvetica');

        // Revised Layout to fit A4 (Margin 50, Width 495)
        // Name   : x=60, w=140
        // Email  : x=210, w=150
        // Speaks : x=370, w=50 (Center)
        // Time   : x=430, w=50 (Center)
        // Score  : x=490, w=50 (Center)

        doc.text(columns[0], 60, y, { width: 140, height: 14, ellipsis: true });
        doc.text(columns[1], 210, y, { width: 150, height: 14, ellipsis: true });
        doc.text(columns[2], 370, y, { width: 50, align: 'center' });
        doc.text(columns[3], 430, y, { width: 50, align: 'center' });
        doc.text(columns[4], 490, y, { width: 50, align: 'center' });
    }

    _calculateDuration(start, end) {
        if (!start) return '0s';
        const s = new Date(start);
        const e = end ? new Date(end) : new Date();
        const diffMs = e - s;
        const mins = Math.floor(diffMs / 60000);
        const secs = Math.floor((diffMs % 60000) / 1000);
        return `${mins}m ${secs}s`;
    }

    _generateInsights(stats) {
        const insights = [];

        // 1. Participation Insight
        const rate = parseFloat(stats.participationRate);
        if (!stats.studentPerformance?.length) {
            return [{ type: 'neutral', title: 'No attendance yet', description: 'No students joined this session.' }];
        }
        if (rate > 60) {
            insights.push({
                type: 'positive',
                title: 'High Participation',
                description: `Great engagement! ${rate}% of users participated in the discussion.`
            });
        } else if (rate < 20) {
            insights.push({
                type: 'negative',
                title: 'Low Participation',
                description: `Only ${rate}% of users spoke. Consider prompting quiet students next time.`
            });
        } else {
            insights.push({
                type: 'neutral',
                title: 'Moderate Participation',
                description: `${rate}% of the class contributed to the session.`
            });
        }

        // 2. Dominance Insight
        if (stats.studentPerformance.some(student => student.speakCount > 0)) {
            const top = stats.studentPerformance[0];
            const longest = stats.studentPerformance.reduce((best, row) =>
                Number(row.totalDuration) > Number(best.totalDuration) ? row : best);
            const realTotal = stats.studentPerformance.reduce((acc, s) => acc + parseFloat(s.totalDuration), 0);

            if (realTotal > 0) {
                const dominance = (parseFloat(longest.totalDuration) / realTotal) * 100;
                if (dominance > 40) {
                    insights.push({
                        type: 'neutral',
                        title: 'Dominant Speaker',
                        description: `${longest.name} contributed ${dominance.toFixed(1)}% of the total speaking time.`
                    });
                }
            }

            // 3. Top Performer
            insights.push({
                type: 'positive',
                title: 'Top Contributor',
                description: `${top.name} achieved the highest engagement score of ${top.engagementScore}.`
            });
        }

        // 4. Ghost Insight
        if (stats.ghostUsers && stats.ghostUsers.length > 3) {
            insights.push({
                type: 'negative',
                title: 'Silent Group Detected',
                description: `${stats.ghostUsers.length} users did not speak at all.`
            });
        }

        return insights;
    }
}

module.exports = new ReportService();
