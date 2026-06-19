import PDFDocument from 'pdfkit';

// Helper to format minutes to H:MM
const formatMinutes = (totalMins: number): string => {
  const m = Math.round(totalMins);
  if (isNaN(m) || m === 0) return '0:00';
  const hrs = Math.floor(m / 60);
  const mins = m % 60;
  return `${hrs}:${mins.toString().padStart(2, '0')}`;
};

// Helper to format Date
const formatDate = (dateInput: any): string => {
  if (!dateInput) return 'N/A';
  try {
    const d = new Date(dateInput);
    if (isNaN(d.getTime())) return 'N/A';
    return d.toLocaleDateString('en-US', { 
      year: 'numeric', 
      month: 'short', 
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return 'N/A';
  }
};

// Check page bounds and auto-break
const checkPageBreak = (doc: any, neededHeight: number) => {
  if (doc.y + neededHeight > doc.page.height - 50) {
    doc.addPage();
    return true;
  }
  return false;
};

// Drawing a vertical left-border bar for section headers
const drawSectionHeader = (doc: any, title: string) => {
  checkPageBreak(doc, 45);
  doc.moveDown(1);
  const currentY = doc.y;
  doc.rect(50, currentY, 5, 20).fill('#1976d2');
  doc.fontSize(12).font('Helvetica-Bold').fillColor('#333333').text(title, 65, currentY + 4);
  doc.moveDown(1.2);
};

// Page header & footer pass (called as second pass)
const addHeadersAndFooters = (doc: any, title: string) => {
  const pages = doc.bufferedPageRange();
  for (let i = 0; i < pages.count; i++) {
    doc.switchToPage(i);
    
    // Temporarily disable margins to prevent autoPageBreak when drawing header/footer text outside margins
    const oldMargins = { ...doc.page.margins };
    doc.page.margins = { top: 0, bottom: 0, left: 0, right: 0 };
    
    // Header
    doc.fontSize(8).font('Helvetica').fillColor('#666666').text(title, 50, 25);
    doc.fontSize(8).fillColor('#666666').text('Remorques Labelle', doc.page.width - 50 - 150, 25, { align: 'right', width: 150 });
    doc.strokeColor('#e0e0e0').lineWidth(0.5).moveTo(50, 35).lineTo(doc.page.width - 50, 35).stroke();
    
    // Footer
    doc.strokeColor('#e0e0e0').lineWidth(0.5).moveTo(50, doc.page.height - 35).lineTo(doc.page.width - 50, doc.page.height - 35).stroke();
    
    const dateStr = new Date().toLocaleString('en-US', { hour12: false });
    doc.fontSize(8).fillColor('#666666').text(`Generated: ${dateStr}`, 50, doc.page.height - 28);
    doc.fontSize(8).fillColor('#666666').text(`Page ${i + 1} of ${pages.count}`, doc.page.width - 50 - 100, doc.page.height - 28, { align: 'right', width: 100 });
    
    // Restore margins
    doc.page.margins = oldMargins;
  }
};
// Draw Table Helper with Autobreak and repeating headers
const drawTable = (
  doc: any,
  title: string,
  columns: Array<{ header: string; key: string; width: number; align?: string }>,
  rows: any[]
) => {
  const startX = 50;
  const rowHeight = 20;
  const headerHeight = 22;
  
  // Helper to draw headers
  const drawHeader = (yPos: number) => {
    doc.rect(startX, yPos, 512, headerHeight).fill('#f4f6f8');
    doc.strokeColor('#e0e0e0').lineWidth(0.5).moveTo(startX, yPos).lineTo(startX + 512, yPos).stroke();
    doc.strokeColor('#e0e0e0').lineWidth(0.5).moveTo(startX, yPos + headerHeight).lineTo(startX + 512, yPos + headerHeight).stroke();
    
    let xPos = startX;
    columns.forEach(col => {
      doc.fontSize(8).font('Helvetica-Bold').fillColor('#333333')
         .text(col.header, xPos + 5, yPos + 6, { width: col.width - 10, align: col.align || 'left' });
      xPos += col.width;
    });
  };
  
  // Check if we need a page break before starting the table
  checkPageBreak(doc, headerHeight + rowHeight + 10);
  
  let currentY = doc.y;
  drawHeader(currentY);
  currentY += headerHeight;
  
  rows.forEach((row, rowIndex) => {
    // Check page break
    if (currentY + rowHeight > doc.page.height - 50) {
      doc.addPage();
      currentY = doc.y; // reset to top margin
      drawHeader(currentY);
      currentY += headerHeight;
    }
    
    // Draw alternating background
    if (rowIndex % 2 === 1) {
      doc.rect(startX, currentY, 512, rowHeight).fill('#fafafa');
    }
    
    // Draw row bottom line
    doc.strokeColor('#eeeeee').lineWidth(0.5).moveTo(startX, currentY + rowHeight).lineTo(startX + 512, currentY + rowHeight).stroke();
    
    let xPos = startX;
    columns.forEach(col => {
      let val = row[col.key];
      if (val === undefined || val === null) val = '';
      
      doc.fontSize(8).font('Helvetica').fillColor('#333333');
      
      // Status formatting
      if (col.key === 'status') {
        const status = String(val).toLowerCase();
        let color = '#7f8c8d'; // pending / default (grey)
        if (status === 'completed') color = '#27ae60'; // green
        else if (status === 'active' || status === 'in_progress') color = '#1976d2'; // blue
        else if (status === 'paused') color = '#e67e22'; // orange
        
        doc.font('Helvetica-Bold').fillColor(color);
      }
      
      doc.text(String(val), xPos + 5, currentY + 5, { width: col.width - 10, align: col.align || 'left', ellipsis: true });
      xPos += col.width;
    });
    
    currentY += rowHeight;
  });
  
  doc.y = currentY;
  doc.moveDown(1);
};

export const generateJobReportPDF = async (data: any, managerName: string, reportPeriod: { startDate?: string; endDate?: string }): Promise<any> => {
  const doc = new PDFDocument({ margin: 50, bufferPages: true });
  
  const job = data.jobDetails || {};
  const summary = data.summary || {};
  const employeeBreakdown = data.employeeBreakdown || [];
  const taskBreakdown = data.taskBreakdown || [];
  
  // ==========================================
  // COVER HEADER & META INFORMATION
  // ==========================================
  doc.rect(50, 50, 512, 60).fill('#1976d2');
  doc.fontSize(16).font('Helvetica-Bold').fillColor('#ffffff').text('REMORQUES LABELLE', 70, 62);
  doc.fontSize(11).font('Helvetica').fillColor('#e3f2fd').text(`JOB REPORT: #${job.jobNumber}`, 70, 83);
  doc.moveDown(2.5);
  
  let metaY = doc.y;
  doc.fontSize(9).font('Helvetica-Bold').fillColor('#333333').text('Generated By:', 50, metaY);
  doc.font('Helvetica').fillColor('#555555').text(managerName, 130, metaY);
  
  doc.font('Helvetica-Bold').fillColor('#333333').text('Generated Date:', 300, metaY);
  doc.font('Helvetica').fillColor('#555555').text(new Date().toLocaleString(), 390, metaY);
  
  doc.moveDown(0.6);
  metaY = doc.y;
  
  doc.font('Helvetica-Bold').fillColor('#333333').text('Report Period:', 50, metaY);
  const periodText = (reportPeriod.startDate && reportPeriod.endDate)
    ? `${reportPeriod.startDate} to ${reportPeriod.endDate}`
    : 'All Time';
  doc.font('Helvetica').fillColor('#555555').text(periodText, 130, metaY);
  
  doc.moveDown(1.5);
  doc.strokeColor('#cccccc').lineWidth(0.5).moveTo(50, doc.y).lineTo(50 + 512, doc.y).stroke();
  doc.moveDown(1);
  
  // ==========================================
  // SECTION 1: JOB DETAILS (2-Column Grid)
  // ==========================================
  drawSectionHeader(doc, 'Section 1 — Job Details');
  
  const details = [
    { label: 'Job Number', val: job.jobNumber },
    { label: 'Trailer Brand', val: job.trailerBrand || 'N/A' },
    { label: 'Trailer Serial', val: job.trailerSerial || 'N/A' },
    { label: 'Customer Name', val: job.customerName || 'N/A' },
    { label: 'Customer Number', val: job.customerNumber || 'N/A' },
    { label: 'Category', val: job.category ? job.category.replace('_', ' ').toUpperCase() : 'N/A' },
    { label: 'Status', val: job.status ? job.status.toUpperCase() : 'N/A' },
    { label: 'Created Date', val: formatDate(job.createdAt) },
    { label: 'Completed Date', val: formatDate(job.completedAt) },
    { label: 'Total Tasks', val: String(summary.totalTasks) },
    { label: 'Completed Tasks', val: String(summary.completedTasks) }
  ];
  
  let gridY = doc.y;
  details.forEach((item, index) => {
    const isRightCol = index % 2 === 1;
    const x = isRightCol ? 300 : 50;
    const y = gridY + Math.floor(index / 2) * 16;
    
    checkPageBreak(doc, 20);
    
    doc.fontSize(8.5).font('Helvetica-Bold').fillColor('#666666').text(item.label + ':', x, y);
    doc.font('Helvetica').fillColor('#333333').text(item.val, x + 90, y, { width: 150, ellipsis: true });
  });
  
  doc.y = gridY + Math.ceil(details.length / 2) * 16;
  doc.moveDown(1.5);
  
  // ==========================================
  // SECTION 2: SUMMARY STATISTICS (KPI Cards)
  // ==========================================
  drawSectionHeader(doc, 'Section 2 — Summary Statistics');
  
  const cards = [
    { label: 'Total Job Time', value: formatMinutes(summary.totalJobTime), color: '#1976d2' },
    { label: 'Total Task Time', value: formatMinutes(summary.totalTaskTime), color: '#0d47a1' },
    { label: 'Total Employees', value: String(summary.totalEmployees), color: '#e67e22' },
    { label: 'Total Tasks', value: String(summary.totalTasks), color: '#27ae60' },
    { label: 'Completed Tasks', value: String(summary.completedTasks), color: '#8e44ad' },
    { 
      label: 'Efficiency', 
      value: summary.jobEfficiency !== 'N/A' ? `${summary.jobEfficiency}%` : 'N/A', 
      color: summary.jobEfficiency !== 'N/A' && summary.jobEfficiency > 100 ? '#27ae60' : '#7f8c8d' 
    }
  ];
  
  const startX = 50;
  let startY = doc.y;
  const colWidth = 160;
  const rowHeight = 45;
  const gap = 15;
  
  checkPageBreak(doc, 120);
  startY = doc.y;
  
  cards.forEach((card, i) => {
    const row = Math.floor(i / 3);
    const col = i % 3;
    const x = startX + col * (colWidth + gap);
    const y = startY + row * (rowHeight + gap);
    
    doc.rect(x, y, colWidth, rowHeight).fill('#f8f9fa');
    doc.strokeColor('#e0e0e0').lineWidth(0.5).rect(x, y, colWidth, rowHeight).stroke();
    doc.rect(x, y, 4, rowHeight).fill(card.color);
    
    doc.fontSize(8).font('Helvetica-Bold').fillColor('#666666').text(card.label.toUpperCase(), x + 12, y + 10, { width: colWidth - 20 });
    doc.fontSize(14).font('Helvetica-Bold').fillColor('#333333').text(card.value, x + 12, y + 22, { width: colWidth - 20 });
  });
  
  doc.y = startY + 2 * (rowHeight + gap);
  doc.moveDown(1.5);
  
  // ==========================================
  // SECTION 3: EFFICIENCY ANALYSIS
  // ==========================================
  drawSectionHeader(doc, 'Section 3 — Efficiency Analysis');
  checkPageBreak(doc, 70);
  
  const effVal = summary.jobEfficiency;
  let statusText = 'On Track';
  let pillColor = '#7f8c8d';
  let warningMessage = 'No tasks have been completed to evaluate schedule efficiency.';
  
  if (effVal !== 'N/A') {
    const numericEff = parseFloat(String(effVal));
    if (numericEff > 105) {
      statusText = 'Ahead of Schedule';
      pillColor = '#27ae60';
      warningMessage = `The team is working efficiently and is currently ahead of schedule, completing tasks in less time than estimated.`;
    } else if (numericEff < 95) {
      statusText = 'Behind Schedule';
      pillColor = '#e74c3c';
      warningMessage = `The team is taking longer than estimated to complete tasks. Action may be needed to review workload or estimations.`;
    } else {
      statusText = 'On Track';
      pillColor = '#1976d2';
      warningMessage = `The team is matching estimations closely and completing tasks on schedule.`;
    }
  }
  
  const effY = doc.y;
  doc.rect(50, effY, 512, 55).fill('#fdfefe');
  doc.strokeColor('#e0e0e0').lineWidth(0.5).rect(50, effY, 512, 55).stroke();
  
  // Draw colored status pill
  doc.rect(65, effY + 12, 110, 16).fill(pillColor);
  doc.fontSize(7.5).font('Helvetica-Bold').fillColor('#ffffff').text(statusText.toUpperCase(), 65, effY + 16, { width: 110, align: 'center' });
  
  // Details list
  doc.fontSize(8.5).font('Helvetica-Bold').fillColor('#333333').text('Est. Time:', 195, effY + 12);
  const totalEstMins = taskBreakdown.reduce((sum: number, t: any) => sum + (t.estimatedMinutes || 0), 0);
  doc.font('Helvetica').fillColor('#555555').text(formatMinutes(totalEstMins), 250, effY + 12);
  
  doc.font('Helvetica-Bold').fillColor('#333333').text('Act. Time:', 195, effY + 28);
  const totalActMins = taskBreakdown.reduce((sum: number, t: any) => sum + (t.actualMinutes || 0), 0);
  doc.font('Helvetica').fillColor('#555555').text(formatMinutes(totalActMins), 250, effY + 28);
  
  const diffMins = totalEstMins - totalActMins;
  doc.font('Helvetica-Bold').fillColor('#333333').text('Difference:', 320, effY + 12);
  const diffPrefix = diffMins >= 0 ? '+' : '';
  const diffColor = diffMins >= 0 ? '#27ae60' : '#e74c3c';
  doc.font('Helvetica-Bold').fillColor(diffColor).text(`${diffPrefix}${formatMinutes(diffMins)}`, 390, effY + 12);
  
  doc.fontSize(8).font('Helvetica-Oblique').fillColor('#7f8c8d').text(warningMessage, 320, effY + 28, { width: 230 });
  
  doc.y = effY + 55;
  doc.moveDown(2);
  
  // ==========================================
  // SECTION 4: TIME BY EMPLOYEE CHART
  // ==========================================
  drawSectionHeader(doc, 'Section 4 — Time By Employee Chart');
  if (employeeBreakdown.length > 0) {
    const chartHeight = Math.max(120, employeeBreakdown.length * 24 + 40);
    checkPageBreak(doc, chartHeight + 20);
    
    const cStartY = doc.y;
    doc.rect(50, cStartY, 512, chartHeight).fill('#fdfefe');
    doc.strokeColor('#e0e0e0').lineWidth(0.5).rect(50, cStartY, 512, chartHeight).stroke();
    
    // Find max time for scale
    let maxTime = Math.max(...employeeBreakdown.map((e: any) => e.totalJobTime || 0));
    if (maxTime === 0) maxTime = 60;
    
    const labelWidth = 110;
    const barAreaWidth = 360;
    const contentStartY = cStartY + 15;
    
    employeeBreakdown.forEach((emp: any, index: number) => {
      const y = contentStartY + index * 22;
      
      // Name
      doc.fontSize(8.5).font('Helvetica-Bold').fillColor('#555555')
         .text(emp.employeeName, 60, y + 4, { width: labelWidth, align: 'right', ellipsis: true });
         
      // Bar background
      const barX = 60 + labelWidth + 10;
      const barY = y + 2;
      const maxW = barAreaWidth - 30;
      
      doc.rect(barX, barY, maxW, 11).fill('#f1f3f5');
      
      // Actual Bar
      const actW = (emp.totalJobTime / maxTime) * maxW;
      if (actW > 0) {
        doc.rect(barX, barY, actW, 11).fill('#1976d2');
      }
      
      // Hours Text
      const textVal = (emp.totalJobTime / 60).toFixed(1) + 'h';
      doc.fontSize(8).font('Helvetica-Bold').fillColor('#333333')
         .text(textVal, barX + Math.max(4, actW + 5), y + 3);
    });
    
    // Draw Axis at bottom of chart
    const axisY = cStartY + chartHeight - 20;
    doc.strokeColor('#cccccc').lineWidth(0.5).moveTo(60 + labelWidth + 10, axisY).lineTo(60 + labelWidth + 10 + barAreaWidth - 30, axisY).stroke();
    
    const ticks = 4;
    const barX = 60 + labelWidth + 10;
    const maxW = barAreaWidth - 30;
    for (let i = 0; i <= ticks; i++) {
      const tickX = barX + (i / ticks) * maxW;
      doc.strokeColor('#dddddd').lineWidth(0.5).moveTo(tickX, contentStartY).lineTo(tickX, axisY).stroke();
      
      const tickMins = (i / ticks) * maxTime;
      const tickText = (tickMins / 60).toFixed(1) + 'h';
      doc.fontSize(7).font('Helvetica').fillColor('#888888')
         .text(tickText, tickX - 15, axisY + 3, { width: 30, align: 'center' });
    }
    
    doc.y = cStartY + chartHeight;
  } else {
    doc.fontSize(9).font('Helvetica-Oblique').fillColor('#888888').text('No employee data available for chart.', 55, doc.y);
  }
  doc.moveDown(2);
  
  // ==========================================
  // SECTION 5: LABOR DISTRIBUTION CHART
  // ==========================================
  drawSectionHeader(doc, 'Section 5 — Labor Distribution Chart');
  
  let totalCompletedTasks = 0;
  employeeBreakdown.forEach((emp: any) => {
    totalCompletedTasks += (emp.completedTasks && emp.completedTasks.length) || 0;
  });
  
  const chartHeight = 150;
  checkPageBreak(doc, chartHeight + 20);
  const cStartY = doc.y;
  
  doc.rect(50, cStartY, 512, chartHeight).fill('#fdfefe');
  doc.strokeColor('#e0e0e0').lineWidth(0.5).rect(50, cStartY, 512, chartHeight).stroke();
  
  const cx = 150;
  const cy = cStartY + 75;
  const r = 50;
  const palette = ['#1976d2', '#27ae60', '#e67e22', '#8e44ad', '#e74c3c', '#1abc9c', '#2c3e50', '#f1c40f'];
  
  if (totalCompletedTasks === 0) {
    doc.circle(cx, cy, r).fill('#e9ecef');
    doc.fontSize(8.5).font('Helvetica-Oblique').fillColor('#7f8c8d')
       .text('No completed tasks registered for this job. Pie chart distribution is empty.', cx + r + 30, cy - 8, { width: 250 });
  } else {
    let currentAngle = -90; // start at 12 o'clock
    
    employeeBreakdown.forEach((emp: any, index: number) => {
      const compTasks = (emp.completedTasks && emp.completedTasks.length) || 0;
      if (compTasks === 0) return;
      
      const sweep = (compTasks / totalCompletedTasks) * 360;
      const endAngle = currentAngle + sweep;
      const color = palette[index % palette.length];
      
      const startRad = (currentAngle * Math.PI) / 180;
      const endRad = (endAngle * Math.PI) / 180;
      
      doc.moveTo(cx, cy);
      (doc as any).arc(cx, cy, r, startRad, endRad);
      doc.lineTo(cx, cy)
         .fill(color);
         
      currentAngle = endAngle;
    });
    
    // Legend
    const legendX = cx + r + 40;
    let legendY = cStartY + 25;
    
    employeeBreakdown.forEach((emp: any, index: number) => {
      const compTasks = (emp.completedTasks && emp.completedTasks.length) || 0;
      const percent = ((compTasks / totalCompletedTasks) * 100).toFixed(1);
      const color = palette[index % palette.length];
      
      doc.rect(legendX, legendY, 9, 9).fill(color);
      doc.fontSize(8.5).font('Helvetica').fillColor('#555555')
         .text(`${emp.employeeName} (${percent}%) - ${compTasks} task(s)`, legendX + 15, legendY - 1, { width: 240, ellipsis: true });
         
      legendY += 15;
    });
  }
  
  doc.y = cStartY + chartHeight;
  doc.moveDown(2);
  
  // ==========================================
  // SECTION 6: ESTIMATED VS ACTUAL TASK TIME CHART
  // ==========================================
  drawSectionHeader(doc, 'Section 6 — Estimated vs Actual Task Time');
  
  if (taskBreakdown.length > 0) {
    const graphH = 150;
    const chartH = graphH + 50;
    checkPageBreak(doc, chartH + 20);
    
    const tcStartY = doc.y;
    doc.rect(50, tcStartY, 512, chartH).fill('#fdfefe');
    doc.strokeColor('#e0e0e0').lineWidth(0.5).rect(50, tcStartY, 512, chartH).stroke();
    
    let maxTaskMins = Math.max(
      ...taskBreakdown.map((t: any) => t.actualMinutes || 0),
      ...taskBreakdown.map((t: any) => t.estimatedMinutes || 0)
    );
    if (maxTaskMins === 0) maxTaskMins = 60;
    
    const axisX = 40;
    const graphW = 450;
    const startGraphX = 50 + axisX;
    const startGraphY = tcStartY + 15;
    const drawAreaH = graphH - 25;
    
    // Grid ticks Y-axis
    const ticks = 4;
    for (let i = 0; i <= ticks; i++) {
      const tickY = startGraphY + drawAreaH - (i / ticks) * drawAreaH;
      doc.strokeColor('#dddddd').lineWidth(0.5).moveTo(startGraphX, tickY).lineTo(startGraphX + graphW - 10, tickY).stroke();
      
      const tickText = Math.round((i / ticks) * maxTaskMins) + 'm';
      doc.fontSize(7).font('Helvetica').fillColor('#888888')
         .text(tickText, 52, tickY - 4, { width: axisX - 6, align: 'right' });
    }
    
    // Draw columns
    const capTasks = taskBreakdown.slice(0, 12); // cap to 12 tasks for readability
    const taskColW = (graphW - 20) / capTasks.length;
    
    capTasks.forEach((task: any, index: number) => {
      const colX = startGraphX + 10 + index * taskColW;
      const barW = Math.max(3, taskColW * 0.35);
      
      // Estimated (Light Grey)
      const estH = (task.estimatedMinutes / maxTaskMins) * drawAreaH;
      const estY = startGraphY + drawAreaH - estH;
      if (estH > 0) {
        doc.rect(colX, estY, barW, estH).fill('#cccccc');
      }
      
      // Actual (Blue / Red if exceeded)
      const actH = (task.actualMinutes / maxTaskMins) * drawAreaH;
      const actY = startGraphY + drawAreaH - actH;
      if (actH > 0) {
        const isOver = task.actualMinutes > task.estimatedMinutes && task.estimatedMinutes > 0;
        doc.rect(colX + barW + 2, actY, barW, actH).fill(isOver ? '#e74c3c' : '#1976d2');
      }
      
      // Name label rotated/truncated
      doc.fontSize(6).font('Helvetica').fillColor('#666666')
         .text(task.taskName, colX - 2, startGraphY + drawAreaH + 4, { width: taskColW + 4, align: 'center', height: 20, ellipsis: true });
    });
    
    // Legend
    const legendX = startGraphX + graphW - 170;
    const legendY = tcStartY + 8;
    doc.rect(legendX, legendY, 7, 7).fill('#cccccc');
    doc.fontSize(7).font('Helvetica').fillColor('#555555').text('Estimated', legendX + 10, legendY - 1);
    
    doc.rect(legendX + 55, legendY, 7, 7).fill('#1976d2');
    doc.fontSize(7).font('Helvetica').fillColor('#555555').text('Actual', legendX + 65, legendY - 1);
    
    doc.rect(legendX + 100, legendY, 7, 7).fill('#e74c3c');
    doc.fontSize(7).font('Helvetica').fillColor('#555555').text('Over Budget', legendX + 110, legendY - 1);
    
    doc.y = tcStartY + chartH;
  } else {
    doc.fontSize(9).font('Helvetica-Oblique').fillColor('#888888').text('No task breakdown available for chart.', 55, doc.y);
  }
  
  doc.moveDown(2);
  
  // ==========================================
  // SECTION 7 & 8: EMPLOYEE CONTRIBUTION & LABOR DETAILS
  // ==========================================
  drawSectionHeader(doc, 'Section 7 & 8 — Employee Contribution Details');
  
  const empTableCols = [
    { header: 'Employee Name', key: 'employeeName', width: 110 },
    { header: 'Job Time', key: 'jobTimeStr', width: 60, align: 'right' },
    { header: 'Task Time', key: 'taskTimeStr', width: 60, align: 'right' },
    { header: 'Pause Time', key: 'pauseTimeStr', width: 55, align: 'right' },
    { header: 'Meal Time', key: 'mealTimeStr', width: 55, align: 'right' },
    { header: 'Standby Time', key: 'standbyTimeStr', width: 60, align: 'right' },
    { header: 'Tasks', key: 'tasksWorked', width: 42, align: 'center' },
    { header: 'Contrib %', key: 'contributionPercentStr', width: 70, align: 'right' }
  ];
  
  // format row objects
  const empTableRows = employeeBreakdown.map((emp: any) => ({
    employeeName: emp.employeeName,
    jobTimeStr: formatMinutes(emp.totalJobTime),
    taskTimeStr: formatMinutes(emp.totalTaskTime),
    pauseTimeStr: formatMinutes(emp.pauseTime),
    mealTimeStr: formatMinutes(emp.mealTime),
    standbyTimeStr: formatMinutes(emp.standbyTime),
    tasksWorked: String(emp.tasksWorked),
    contributionPercentStr: `${emp.contributionPercent}%`
  }));
  
  drawTable(doc, 'Employee Contribution Table', empTableCols, empTableRows);
  
  // ==========================================
  // SECTION 9: TASK BREAKDOWN TABLE
  // ==========================================
  drawSectionHeader(doc, 'Section 9 — Task Breakdown');
  
  const taskTableCols = [
    { header: 'Task Name', key: 'taskName', width: 170 },
    { header: 'Assigned Employees', key: 'assignedStr', width: 140 },
    { header: 'Estimated', key: 'estimatedStr', width: 65, align: 'right' },
    { header: 'Actual', key: 'actualStr', width: 65, align: 'right' },
    { header: 'Status', key: 'status', width: 72, align: 'center' }
  ];
  
  const taskTableRows = taskBreakdown.map((task: any) => ({
    taskName: task.taskName,
    assignedStr: task.assignedEmployees.join(', ') || 'None',
    estimatedStr: formatMinutes(task.estimatedMinutes),
    actualStr: formatMinutes(task.actualMinutes),
    status: task.status
  }));
  
  drawTable(doc, 'Task Breakdown', taskTableCols, taskTableRows);
  
  // ==========================================
  // SECTION 10: EMPLOYEE TASK CONTRIBUTION
  // ==========================================
  drawSectionHeader(doc, 'Section 10 — Employee Task Contribution');
  
  employeeBreakdown.forEach((emp: any) => {
    // Find all tasks worked by this employee on this job
    const employeeTasks = taskBreakdown.filter((task: any) => {
      return task.labor.some((log: any) => log.employeeName === emp.employeeName);
    });
    
    // Check if we need page break before starting employee card
    checkPageBreak(doc, 60);
    
    const startX = 50;
    const headerHeight = 20;
    const subHeaderHeight = 18;
    const rowHeight = 18;
    
    const drawEmployeeHeader = (yPos: number, isContinued = false) => {
      doc.rect(startX, yPos, 512, headerHeight).fill('#e3f2fd');
      doc.fontSize(9).font('Helvetica-Bold').fillColor('#0d47a1')
         .text(`Tasks Logged for ${emp.employeeName}${isContinued ? ' (Continued)' : ''}`, startX + 10, yPos + 6);
      
      const subY = yPos + headerHeight;
      doc.rect(startX, subY, 512, subHeaderHeight).fill('#fafafa');
      doc.strokeColor('#cccccc').lineWidth(0.5).moveTo(startX, subY).lineTo(startX + 512, subY).stroke();
      doc.strokeColor('#cccccc').lineWidth(0.5).moveTo(startX, subY + subHeaderHeight).lineTo(startX + 512, subY + subHeaderHeight).stroke();
      
      // Draw subheader labels
      doc.fontSize(7.5).font('Helvetica-Bold').fillColor('#666666');
      doc.text('Task Name', startX + 10, subY + 5, { width: 200 });
      doc.text('Status', startX + 220, subY + 5, { width: 55, align: 'center' });
      doc.text('Est. Time', startX + 280, subY + 5, { width: 70, align: 'right' });
      doc.text('Your Time', startX + 355, subY + 5, { width: 70, align: 'right' });
      doc.text('Efficiency', startX + 430, subY + 5, { width: 72, align: 'right' });
    };
    
    let currentY = doc.y;
    
    if (employeeTasks.length === 0) {
      doc.rect(startX, currentY, 512, 35).fill('#fdfefe');
      doc.strokeColor('#e0e0e0').lineWidth(0.5).rect(startX, currentY, 512, 35).stroke();
      doc.fontSize(8.5).font('Helvetica-Oblique').fillColor('#888888')
         .text(`No task logs recorded for ${emp.employeeName}.`, startX + 15, currentY + 12);
      doc.y = currentY + 35;
      doc.moveDown(1.5);
      return;
    }
    
    drawEmployeeHeader(currentY);
    currentY += headerHeight + subHeaderHeight;
    
    let totalEst = 0;
    let totalAct = 0;
    
    employeeTasks.forEach((task: any, rowIndex: number) => {
      // Sum user's labor for this task
      const userLaborMins = task.labor
        .filter((l: any) => l.employeeName === emp.employeeName)
        .reduce((sum: number, l: any) => sum + (l.duration || 0), 0);
        
      totalEst += (task.estimatedMinutes || 0);
      totalAct += userLaborMins;
      
      // Check page break
      if (currentY + rowHeight > doc.page.height - 50) {
        doc.addPage();
        currentY = doc.y;
        drawEmployeeHeader(currentY, true);
        currentY += headerHeight + subHeaderHeight;
      }
      
      // Draw background alternating color
      if (rowIndex % 2 === 1) {
        doc.rect(startX, currentY, 512, rowHeight).fill('#fcfcfc');
      }
      
      // Bottom line
      doc.strokeColor('#eeeeee').lineWidth(0.5).moveTo(startX, currentY + rowHeight).lineTo(startX + 512, currentY + rowHeight).stroke();
      
      // Draw columns
      doc.fontSize(8).font('Helvetica').fillColor('#333333')
         .text(task.taskName, startX + 10, currentY + 5, { width: 200, ellipsis: true });
         
      // Status
      const status = task.status.toLowerCase();
      let statusColor = '#7f8c8d';
      if (status === 'completed') statusColor = '#27ae60';
      else if (status === 'active' || status === 'in_progress') statusColor = '#1976d2';
      else if (status === 'paused') statusColor = '#e67e22';
      doc.font('Helvetica-Bold').fillColor(statusColor).text(task.status.toUpperCase(), startX + 220, currentY + 5, { width: 55, align: 'center' });
      
      // Est
      doc.font('Helvetica').fillColor('#555555').text(formatMinutes(task.estimatedMinutes), startX + 280, currentY + 5, { width: 70, align: 'right' });
      
      // Act
      doc.font('Helvetica').fillColor('#333333').text(formatMinutes(userLaborMins), startX + 355, currentY + 5, { width: 70, align: 'right' });
      
      // Task Efficiency
      let taskEffStr = 'N/A';
      let taskEffColor = '#7f8c8d';
      if (userLaborMins > 0 && task.estimatedMinutes > 0) {
        const effVal = (task.estimatedMinutes / userLaborMins) * 100;
        taskEffStr = Math.round(effVal) + '%';
        if (effVal > 100) taskEffColor = '#27ae60'; // Ahead
        else if (effVal < 90) taskEffColor = '#e74c3c'; // Behind
        else taskEffColor = '#1976d2'; // On Track
      }
      doc.font('Helvetica-Bold').fillColor(taskEffColor).text(taskEffStr, startX + 430, currentY + 5, { width: 72, align: 'right' });
      
      currentY += rowHeight;
    });
    
    // Draw Totals row for this employee
    const totalRowHeight = 20;
    if (currentY + totalRowHeight > doc.page.height - 50) {
      doc.addPage();
      currentY = doc.y;
    }
    
    // Total Row background
    doc.rect(startX, currentY, 512, totalRowHeight).fill('#f8f9fa');
    doc.strokeColor('#cccccc').lineWidth(0.5).moveTo(startX, currentY).lineTo(startX + 512, currentY).stroke();
    doc.strokeColor('#cccccc').lineWidth(0.5).moveTo(startX, currentY + totalRowHeight).lineTo(startX + 512, currentY + totalRowHeight).stroke();
    
    doc.fontSize(8).font('Helvetica-Bold').fillColor('#333333')
       .text('Total Logged Time:', startX + 10, currentY + 6);
    doc.font('Helvetica-Bold').fillColor('#1976d2')
       .text(formatMinutes(totalAct), startX + 110, currentY + 6);
       
    // Average efficiency
    let avgEffStr = 'N/A';
    let avgEffColor = '#7f8c8d';
    if (totalAct > 0 && totalEst > 0) {
      const avgEff = (totalEst / totalAct) * 100;
      avgEffStr = Math.round(avgEff) + '%';
      if (avgEff > 100) avgEffColor = '#27ae60';
      else if (avgEff < 90) avgEffColor = '#e74c3c';
      else avgEffColor = '#1976d2';
    }
    
    doc.font('Helvetica-Bold').fillColor('#333333')
       .text('Average Contribution Efficiency:', startX + 240, currentY + 6);
    doc.font('Helvetica-Bold').fillColor(avgEffColor)
       .text(avgEffStr, startX + 430, currentY + 6, { width: 72, align: 'right' });
       
    currentY += totalRowHeight;
    doc.y = currentY;
    doc.moveDown(1.5);
  });
  
  // ==========================================
  // SECTION 11: ACTIVE WORK SUMMARY (Conditional)
  // ==========================================
  const activeTasks = taskBreakdown.filter((t: any) => t.status === 'active');
  if (activeTasks.length > 0) {
    drawSectionHeader(doc, 'Section 11 — Active Work Summary');
    checkPageBreak(doc, 60);
    
    const activeY = doc.y;
    doc.rect(50, activeY, 512, 45).fill('#e3f2fd');
    doc.strokeColor('#90caf9').lineWidth(0.5).rect(50, activeY, 512, 45).stroke();
    
    doc.fontSize(8.5).font('Helvetica-Bold').fillColor('#1565c0').text('Ongoing Active Tasks Detected', 65, activeY + 10);
    
    const activeEmpNames = [...new Set(activeTasks.flatMap((t: any) => t.assignedEmployees))];
    const summaryStr = `Running Task(s): ${activeTasks.map((t: any) => t.taskName).join(', ')}\nWorking Employee(s): ${activeEmpNames.join(', ')}`;
    doc.fontSize(8).font('Helvetica').fillColor('#0d47a1').text(summaryStr, 65, activeY + 22, { width: 480, height: 20, ellipsis: true });
    
    doc.y = activeY + 45;
    doc.moveDown(2);
  }
  
  // ==========================================
  // SECTION 12: COMPLETION SUMMARY (Visual Progress)
  // ==========================================
  drawSectionHeader(doc, 'Section 12 — Completion Summary');
  checkPageBreak(doc, 65);
  
  const completionRatio = summary.totalTasks > 0 ? (summary.completedTasks / summary.totalTasks) : 0;
  const percentVal = Math.round(completionRatio * 100);
  
  const barY = doc.y;
  doc.fontSize(9).font('Helvetica-Bold').fillColor('#333333').text('Job Completion Progress:', 55, barY);
  
  // Draw Progress track
  const progressW = 300;
  const progressH = 12;
  const trackX = 180;
  
  doc.rect(trackX, barY - 2, progressW, progressH).fill('#e9ecef');
  
  // Draw filled segment
  if (percentVal > 0) {
    const fillW = (percentVal / 100) * progressW;
    const progressColor = percentVal === 100 ? '#27ae60' : '#1976d2';
    doc.rect(trackX, barY - 2, fillW, progressH).fill(progressColor);
  }
  
  // Progress value label
  doc.fontSize(9.5).font('Helvetica-Bold').fillColor('#333333').text(`${percentVal}%`, trackX + progressW + 15, barY - 1);
  
  const ratioStr = `(${summary.completedTasks} of ${summary.totalTasks} Tasks Completed)`;
  doc.fontSize(8).font('Helvetica-Oblique').fillColor('#666666').text(ratioStr, 180, barY + 14);
  
  doc.y = barY + 30;
  
  // ==========================================
  // POST-PROCESSING: HEADERS AND FOOTERS
  // ==========================================
  addHeadersAndFooters(doc, `Job #${job.jobNumber} Report`);
  
  return doc;
};
