import ExcelJS from 'exceljs';

const formatMinutesExcel = (totalMins: number): string => {
  const m = Math.round(totalMins);
  if (isNaN(m) || m <= 0) return '0m';
  const hrs = Math.floor(m / 60);
  const mins = m % 60;
  if (hrs > 0 && mins > 0) return `${hrs}h ${mins.toString().padStart(2, '0')}m`;
  if (hrs > 0) return `${hrs}h`;
  return `${mins}m`;
};

const formatDateExcel = (dateInput: any): string => {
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

const createInCellProgressBar = (percentage: number, length = 12): string => {
  const percent = Math.min(100, Math.max(0, Math.round(percentage)));
  const filledLength = Math.round((percent / 100) * length);
  const emptyLength = length - filledLength;
  const filled = '█'.repeat(filledLength);
  const empty = '░'.repeat(emptyLength);
  return `${filled}${empty} ${percent}%`;
};

// Styling helper: Section header styling
const styleSectionHeader = (sheet: ExcelJS.Worksheet, rowNum: number, title: string) => {
  sheet.mergeCells(`A${rowNum}:I${rowNum}`);
  const cell = sheet.getCell(`A${rowNum}`);
  cell.value = title;
  cell.font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FF0D47A1' } };
  cell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFE3F2FD' } // Light Blue fill
  };
  cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  
  const row = sheet.getRow(rowNum);
  row.height = 26;
  
  // Apply borders to the merged cells range A to I
  for (let col = 1; col <= 9; col++) {
    const rCell = row.getCell(col);
    rCell.border = {
      top: { style: 'thin', color: { argb: 'FFB0BEC5' } },
      bottom: { style: 'medium', color: { argb: 'FF1976D2' } },
      left: { style: 'thin', color: { argb: 'FFB0BEC5' } },
      right: { style: 'thin', color: { argb: 'FFB0BEC5' } }
    };
  }
};

// Styling helper: Table headers
const styleTableHeader = (sheet: ExcelJS.Worksheet, rowNum: number) => {
  const row = sheet.getRow(rowNum);
  row.height = 24;
  row.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
  row.alignment = { vertical: 'middle', horizontal: 'center' };
  
  for (let col = 1; col <= 9; col++) {
    const cell = row.getCell(col);
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF1565C0' } // Corporate blue
    };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFB0BEC5' } },
      bottom: { style: 'medium', color: { argb: 'FF0D47A1' } },
      left: { style: 'thin', color: { argb: 'FFB0BEC5' } },
      right: { style: 'thin', color: { argb: 'FFB0BEC5' } }
    };
  }
};

// Apply standard borders & alternate row colors to data row
const styleDataRow = (row: ExcelJS.Row, rowNum: number, isAlt: boolean) => {
  row.height = 20;
  row.font = { name: 'Arial', size: 10 };
  
  for (let col = 1; col <= 9; col++) {
    const cell = row.getCell(col);
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFE0E0E0' } },
      bottom: { style: 'thin', color: { argb: 'FFE0E0E0' } },
      left: { style: 'thin', color: { argb: 'FFE0E0E0' } },
      right: { style: 'thin', color: { argb: 'FFE0E0E0' } }
    };
    if (isAlt) {
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF9F9F9' }
      };
    }
  }
};

// Primary header row style for raw sheet
const styleHeaderRow = (sheet: ExcelJS.Worksheet, rowNumber = 1) => {
  const row = sheet.getRow(rowNumber);
  row.font = { name: 'Arial', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
  row.alignment = { vertical: 'middle', horizontal: 'center' };
  
  row.eachCell((cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF1976D2' }
    };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFD6D6D6' } },
      bottom: { style: 'medium', color: { argb: 'FF0D47A1' } },
      left: { style: 'thin', color: { argb: 'FFD6D6D6' } },
      right: { style: 'thin', color: { argb: 'FFD6D6D6' } }
    };
  });
  
  row.height = 24;
  sheet.views = [{ state: 'frozen', ySplit: rowNumber }];
};

export const generateJobReportExcel = async (data: any, managerName: string, reportPeriod: { startDate?: string; endDate?: string }): Promise<ExcelJS.Workbook> => {
  const workbook = new ExcelJS.Workbook();
  
  const job = data.jobDetails || {};
  const summary = data.summary || {};
  const employeeBreakdown = data.employeeBreakdown || [];
  const taskBreakdown = data.taskBreakdown || [];
  
  const totalEstimatedMins = taskBreakdown.reduce((sum: number, t: any) => sum + (t.estimatedMinutes || 0), 0);
  const totalActualMins = taskBreakdown.reduce((sum: number, t: any) => sum + (t.actualMinutes || 0), 0);
  
  const hasData = employeeBreakdown.length > 0 || taskBreakdown.length > 0;

  if (!hasData) {
    const dashSheet = workbook.addWorksheet('Job Report Dashboard');
    dashSheet.addRow(['No data available for selected period']).font = { name: 'Arial', size: 11, italic: true };
    return workbook;
  }

  // ==========================================
  // SHEET 1: DASHBOARD
  // ==========================================
  const dashSheet = workbook.addWorksheet('Job Report Dashboard');
  
  // Set Column Widths (Columns A to I)
  dashSheet.columns = [
    { key: 'colA', width: 32 },
    { key: 'colB', width: 18 },
    { key: 'colC', width: 24 },
    { key: 'colD', width: 15 },
    { key: 'colE', width: 16 },
    { key: 'colF', width: 16 },
    { key: 'colG', width: 16 },
    { key: 'colH', width: 16 },
    { key: 'colI', width: 24 }
  ];
  
  // 1. TITLE BANNER
  dashSheet.mergeCells('A1:I1');
  const titleCell = dashSheet.getCell('A1');
  titleCell.value = `JOB REPORT: ${job.jobNumber || 'N/A'}`;
  titleCell.font = { name: 'Arial', size: 16, bold: true, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF1976D2' } // Dark blue
  };
  titleCell.alignment = { vertical: 'middle', horizontal: 'center' };
  dashSheet.getRow(1).height = 36;
  
  // Apply borders to row 1 cells
  for (let col = 1; col <= 9; col++) {
    dashSheet.getRow(1).getCell(col).border = {
      top: { style: 'medium', color: { argb: 'FF0D47A1' } },
      bottom: { style: 'medium', color: { argb: 'FF0D47A1' } },
      left: { style: 'medium', color: { argb: 'FF0D47A1' } },
      right: { style: 'medium', color: { argb: 'FF0D47A1' } }
    };
  }

  // 2. JOB SPECIFICATIONS
  let currentRow = 3;
  styleSectionHeader(dashSheet, currentRow, 'JOB SPECIFICATIONS & METADATA');
  currentRow++; // 4
  
  const specFields = [
    { name: 'Job Number', val: job.jobNumber },
    { name: 'Trailer Brand', val: job.trailerBrand || 'N/A' },
    { keyName: 'trailerSerial', name: 'Trailer Serial', val: job.trailerSerial || 'N/A' },
    { name: 'Customer Name', val: job.customerName || 'N/A' },
    { name: 'Customer Number', val: job.customerNumber || 'N/A' },
    { name: 'Category', val: job.category ? job.category.replace('_', ' ').toUpperCase() : 'N/A' },
    { name: 'Status', val: job.status ? job.status.toUpperCase() : 'N/A' },
    { name: 'Created Date', val: formatDateExcel(job.createdAt) },
    { name: 'Completed Date', val: formatDateExcel(job.completedAt) },
    { name: 'Report Period', val: (reportPeriod.startDate && reportPeriod.endDate) ? `${reportPeriod.startDate} to ${reportPeriod.endDate}` : 'All Time' },
    { name: 'Generated Date', val: new Date().toLocaleString() },
    { name: 'Generated By', val: managerName }
  ];
  
  specFields.forEach((field, index) => {
    const row = dashSheet.getRow(currentRow);
    styleDataRow(row, currentRow, index % 2 === 1);
    
    // Label cell
    const labelCell = row.getCell(1);
    labelCell.value = field.name;
    labelCell.font = { name: 'Arial', size: 10, bold: true };
    labelCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    
    // Value cell (merged B to D to give it wide breathing space)
    dashSheet.mergeCells(`B${currentRow}:D${currentRow}`);
    const valCell = row.getCell(2);
    
    // Ensure we force string type for trailer serial if needed so it displays cleanly
    if (field.keyName === 'trailerSerial') {
      valCell.value = String(field.val);
      valCell.numFmt = '@'; // Force text format
    } else {
      valCell.value = field.val;
    }
    
    valCell.alignment = { vertical: 'middle', horizontal: 'left' };
    
    // Fill the empty merged space cells borders
    for (let c = 2; c <= 4; c++) {
      row.getCell(c).border = {
        top: { style: 'thin', color: { argb: 'FFE0E0E0' } },
        bottom: { style: 'thin', color: { argb: 'FFE0E0E0' } },
        left: { style: 'thin', color: { argb: 'FFE0E0E0' } },
        right: { style: 'thin', color: { argb: 'FFE0E0E0' } }
      };
    }
    
    currentRow++;
  });
  
  currentRow++; // Leave a blank row
  
  // 3. EXECUTIVE SUMMARY KEY PERFORMANCE INDICATORS
  styleSectionHeader(dashSheet, currentRow, 'EXECUTIVE SUMMARY KEY PERFORMANCE INDICATORS');
  currentRow++; // next row
  
  styleTableHeader(dashSheet, currentRow);
  const kpiHeaderRow = dashSheet.getRow(currentRow);
  kpiHeaderRow.getCell(1).value = 'Executive KPI Metric';
  kpiHeaderRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  kpiHeaderRow.getCell(2).value = 'Calculated Value';
  kpiHeaderRow.getCell(2).alignment = { vertical: 'middle', horizontal: 'right' };
  
  dashSheet.mergeCells(`C${currentRow}:I${currentRow}`);
  const progressHeaderCell = kpiHeaderRow.getCell(3);
  progressHeaderCell.value = 'Visual Progress / Efficiency Indicator';
  progressHeaderCell.alignment = { vertical: 'middle', horizontal: 'center' };
  currentRow++;
  
  const completionPercentageVal = summary.totalTasks > 0 ? Math.round((summary.completedTasks / summary.totalTasks) * 100) : 0;
  
  const kpiList = [
    { metric: 'Total Job Worked Time', val: formatMinutesExcel(summary.totalJobTime), rawVal: summary.totalJobTime },
    { metric: 'Total Task Active Time', val: formatMinutesExcel(summary.totalTaskTime), rawVal: summary.totalTaskTime },
    { metric: 'Total Employees Involved', val: summary.totalEmployees, rawVal: summary.totalEmployees },
    { metric: 'Total Tasks Created', val: summary.totalTasks, rawVal: summary.totalTasks },
    { metric: 'Completed Tasks', val: summary.completedTasks, rawVal: summary.completedTasks },
    { metric: 'Remaining Tasks', val: summary.totalTasks - summary.completedTasks, rawVal: summary.totalTasks - summary.completedTasks },
    { metric: 'Completion Percentage', val: `${completionPercentageVal}%`, rawVal: completionPercentageVal, isCompletion: true },
    { metric: 'Total Estimated Minutes', val: formatMinutesExcel(totalEstimatedMins), rawVal: totalEstimatedMins },
    { metric: 'Total Actual Minutes', val: formatMinutesExcel(totalActualMins), rawVal: totalActualMins },
    { metric: 'Overall Job Efficiency', val: summary.jobEfficiency !== 'N/A' ? `${summary.jobEfficiency}%` : 'N/A', rawVal: summary.jobEfficiency, isEfficiency: true },
    { metric: 'Average Time Per Task', val: formatMinutesExcel(summary.averageTaskDuration), rawVal: summary.averageTaskDuration },
    { metric: 'Average Time Per Employee', val: formatMinutesExcel(employeeBreakdown.length > 0 ? summary.totalJobTime / employeeBreakdown.length : 0), rawVal: employeeBreakdown.length > 0 ? summary.totalJobTime / employeeBreakdown.length : 0 }
  ];
  
  kpiList.forEach((kpi, index) => {
    const row = dashSheet.getRow(currentRow);
    styleDataRow(row, currentRow, index % 2 === 1);
    
    const metricCell = row.getCell(1);
    metricCell.value = kpi.metric;
    metricCell.font = { name: 'Arial', size: 10, bold: true };
    metricCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    
    const valCell = row.getCell(2);
    valCell.value = kpi.val;
    valCell.alignment = { vertical: 'middle', horizontal: 'right' };
    
    // Merge C to I for the progress indicator
    dashSheet.mergeCells(`C${currentRow}:I${currentRow}`);
    const indCell = row.getCell(3);
    
    if (kpi.isCompletion) {
      indCell.value = createInCellProgressBar(completionPercentageVal, 25);
      indCell.font = { name: 'Courier New', size: 10, bold: true };
      indCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      
      // Color-coding the value cell background for completion
      if (completionPercentageVal === 100) {
        valCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8F5E9' } };
        valCell.font = { name: 'Arial', size: 10, color: { argb: 'FF2E7D32' }, bold: true };
      } else if (completionPercentageVal >= 50) {
        valCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFDE7' } };
        valCell.font = { name: 'Arial', size: 10, color: { argb: 'FFF57F17' }, bold: true };
      } else {
        valCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFEBEE' } };
        valCell.font = { name: 'Arial', size: 10, color: { argb: 'FFC62828' }, bold: true };
      }
    } else if (kpi.isEfficiency) {
      const eff = parseFloat(String(kpi.rawVal));
      if (!isNaN(eff)) {
        indCell.value = createInCellProgressBar(eff, 25);
        indCell.font = { name: 'Courier New', size: 10, bold: true };
        indCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
        
        // Color-coding the value cell background for efficiency
        if (eff > 100) {
          valCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8F5E9' } };
          valCell.font = { name: 'Arial', size: 10, color: { argb: 'FF2E7D32' }, bold: true };
        } else if (eff >= 80) {
          valCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFDE7' } };
          valCell.font = { name: 'Arial', size: 10, color: { argb: 'FFF57F17' }, bold: true };
        } else {
          valCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFEBEE' } };
          valCell.font = { name: 'Arial', size: 10, color: { argb: 'FFC62828' }, bold: true };
        }
      } else {
        indCell.value = 'N/A';
        indCell.alignment = { vertical: 'middle', horizontal: 'center' };
      }
    } else {
      indCell.value = '';
    }
    
    // Set borders for merged cells
    for (let c = 3; c <= 9; c++) {
      row.getCell(c).border = {
        top: { style: 'thin', color: { argb: 'FFE0E0E0' } },
        bottom: { style: 'thin', color: { argb: 'FFE0E0E0' } },
        left: { style: 'thin', color: { argb: 'FFE0E0E0' } },
        right: { style: 'thin', color: { argb: 'FFE0E0E0' } }
      };
    }
    
    currentRow++;
  });
  
  currentRow++; // Leave a blank row
  
  // 4. EMPLOYEE CONTRIBUTION
  styleSectionHeader(dashSheet, currentRow, 'EMPLOYEE PERFORMANCE & CONTRIBUTION');
  currentRow++;
  
  styleTableHeader(dashSheet, currentRow);
  const empHeaderRow = dashSheet.getRow(currentRow);
  empHeaderRow.getCell(1).value = 'Employee Name';
  empHeaderRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  empHeaderRow.getCell(2).value = 'Job Time';
  empHeaderRow.getCell(2).alignment = { vertical: 'middle', horizontal: 'right' };
  empHeaderRow.getCell(3).value = 'Task Time';
  empHeaderRow.getCell(3).alignment = { vertical: 'middle', horizontal: 'right' };
  empHeaderRow.getCell(4).value = 'Tasks Worked';
  empHeaderRow.getCell(4).alignment = { vertical: 'middle', horizontal: 'center' };
  empHeaderRow.getCell(5).value = 'Active Tasks';
  empHeaderRow.getCell(5).alignment = { vertical: 'middle', horizontal: 'center' };
  empHeaderRow.getCell(6).value = 'Completed';
  empHeaderRow.getCell(6).alignment = { vertical: 'middle', horizontal: 'center' };
  empHeaderRow.getCell(7).value = 'Contribution %';
  empHeaderRow.getCell(7).alignment = { vertical: 'middle', horizontal: 'right' };
  empHeaderRow.getCell(8).value = 'Avg Task Time';
  empHeaderRow.getCell(8).alignment = { vertical: 'middle', horizontal: 'right' };
  
  // Column 9 is empty, merge 8 and 9
  dashSheet.mergeCells(`H${currentRow}:I${currentRow}`);
  empHeaderRow.getCell(8).alignment = { vertical: 'middle', horizontal: 'right' };
  
  currentRow++;
  
  const sortedEmployees = [...employeeBreakdown].sort((a, b) => parseFloat(b.contributionPercent || 0) - parseFloat(a.contributionPercent || 0));
  
  sortedEmployees.forEach((emp, index) => {
    const row = dashSheet.getRow(currentRow);
    styleDataRow(row, currentRow, index % 2 === 1);
    
    row.getCell(1).value = emp.employeeName;
    row.getCell(1).alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    
    row.getCell(2).value = formatMinutesExcel(emp.totalJobTime);
    row.getCell(2).alignment = { vertical: 'middle', horizontal: 'right' };
    
    row.getCell(3).value = formatMinutesExcel(emp.totalTaskTime);
    row.getCell(3).alignment = { vertical: 'middle', horizontal: 'right' };
    
    row.getCell(4).value = emp.tasksWorked;
    row.getCell(4).alignment = { vertical: 'middle', horizontal: 'center' };
    
    // Count active tasks for this user
    const activeTasksCount = taskBreakdown.filter((task: any) => 
      task.status === 'active' && task.labor.some((log: any) => log.employeeName === emp.employeeName)
    ).length;
    row.getCell(5).value = activeTasksCount;
    row.getCell(5).alignment = { vertical: 'middle', horizontal: 'center' };
    
    row.getCell(6).value = (emp.completedTasks && emp.completedTasks.length) || 0;
    row.getCell(6).alignment = { vertical: 'middle', horizontal: 'center' };
    
    row.getCell(7).value = `${emp.contributionPercent}%`;
    row.getCell(7).alignment = { vertical: 'middle', horizontal: 'right' };
    
    const avgTaskMins = emp.tasksWorked > 0 ? emp.totalTaskTime / emp.tasksWorked : 0;
    dashSheet.mergeCells(`H${currentRow}:I${currentRow}`);
    const avgCell = row.getCell(8);
    avgCell.value = formatMinutesExcel(avgTaskMins);
    avgCell.alignment = { vertical: 'middle', horizontal: 'right' };
    
    // Border for merged cell
    row.getCell(9).border = {
      top: { style: 'thin', color: { argb: 'FFE0E0E0' } },
      bottom: { style: 'thin', color: { argb: 'FFE0E0E0' } },
      left: { style: 'thin', color: { argb: 'FFE0E0E0' } },
      right: { style: 'thin', color: { argb: 'FFE0E0E0' } }
    };
    
    currentRow++;
  });
  
  // Total Row
  const totalJobTimeSum = employeeBreakdown.reduce((sum: number, e: any) => sum + (e.totalJobTime || 0), 0);
  const totalTaskTimeSum = employeeBreakdown.reduce((sum: number, e: any) => sum + (e.totalTaskTime || 0), 0);
  const totalTasksSum = employeeBreakdown.reduce((sum: number, e: any) => sum + (e.tasksWorked || 0), 0);
  
  const totalRow = dashSheet.getRow(currentRow);
  styleDataRow(totalRow, currentRow, false);
  totalRow.font = { name: 'Arial', size: 10, bold: true };
  
  totalRow.getCell(1).value = 'Total Overall';
  totalRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  
  totalRow.getCell(2).value = formatMinutesExcel(totalJobTimeSum);
  totalRow.getCell(2).alignment = { vertical: 'middle', horizontal: 'right' };
  
  totalRow.getCell(3).value = formatMinutesExcel(totalTaskTimeSum);
  totalRow.getCell(3).alignment = { vertical: 'middle', horizontal: 'right' };
  
  totalRow.getCell(4).value = totalTasksSum;
  totalRow.getCell(4).alignment = { vertical: 'middle', horizontal: 'center' };
  
  totalRow.getCell(5).value = '';
  totalRow.getCell(6).value = '';
  
  totalRow.getCell(7).value = '100.0%';
  totalRow.getCell(7).alignment = { vertical: 'middle', horizontal: 'right' };
  
  dashSheet.mergeCells(`H${currentRow}:I${currentRow}`);
  totalRow.getCell(8).value = '';
  
  for (let col = 1; col <= 9; col++) {
    totalRow.getCell(col).border = {
      top: { style: 'thin', color: { argb: 'FFB0BEC5' } },
      bottom: { style: 'double', color: { argb: 'FF0D47A1' } },
      left: { style: 'thin', color: { argb: 'FFB0BEC5' } },
      right: { style: 'thin', color: { argb: 'FFB0BEC5' } }
    };
  }
  
  currentRow++;
  currentRow++; // Blank row
  
  // 5. TASK BREAKDOWN & PERFORMANCE
  styleSectionHeader(dashSheet, currentRow, 'TASK BREAKDOWN & PERFORMANCE ANALYSIS');
  currentRow++;
  
  styleTableHeader(dashSheet, currentRow);
  const tHeaderRow = dashSheet.getRow(currentRow);
  tHeaderRow.getCell(1).value = 'Task Name';
  tHeaderRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  tHeaderRow.getCell(2).value = 'Category';
  tHeaderRow.getCell(2).alignment = { vertical: 'middle', horizontal: 'left' };
  tHeaderRow.getCell(3).value = 'Assigned Employees';
  tHeaderRow.getCell(3).alignment = { vertical: 'middle', horizontal: 'left' };
  tHeaderRow.getCell(4).value = 'Status';
  tHeaderRow.getCell(4).alignment = { vertical: 'middle', horizontal: 'center' };
  tHeaderRow.getCell(5).value = 'Estimated';
  tHeaderRow.getCell(5).alignment = { vertical: 'middle', horizontal: 'right' };
  tHeaderRow.getCell(6).value = 'Actual';
  tHeaderRow.getCell(6).alignment = { vertical: 'middle', horizontal: 'right' };
  tHeaderRow.getCell(7).value = 'Difference';
  tHeaderRow.getCell(7).alignment = { vertical: 'middle', horizontal: 'right' };
  tHeaderRow.getCell(8).value = 'Variance %';
  tHeaderRow.getCell(8).alignment = { vertical: 'middle', horizontal: 'right' };
  tHeaderRow.getCell(9).value = 'Comparison Result';
  tHeaderRow.getCell(9).alignment = { vertical: 'middle', horizontal: 'center' };
  
  currentRow++;
  
  taskBreakdown.forEach((task: any, index: number) => {
    const row = dashSheet.getRow(currentRow);
    styleDataRow(row, currentRow, index % 2 === 1);
    
    row.getCell(1).value = task.taskName;
    row.getCell(1).alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    
    row.getCell(2).value = task.category ? task.category.replace('_', ' ').toUpperCase() : 'N/A';
    row.getCell(2).alignment = { vertical: 'middle', horizontal: 'left' };
    
    row.getCell(3).value = task.assignedEmployees.join(', ') || 'None';
    row.getCell(3).alignment = { vertical: 'middle', horizontal: 'left' };
    
    // Status formatting
    const statusCell = row.getCell(4);
    const statusVal = task.status.toUpperCase();
    statusCell.value = statusVal;
    statusCell.alignment = { vertical: 'middle', horizontal: 'center' };
    
    if (task.status === 'completed') {
      statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8F5E9' } };
      statusCell.font = { name: 'Arial', size: 10, color: { argb: 'FF2E7D32' }, bold: true };
    } else if (task.status === 'active' || task.status === 'in_progress') {
      statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE3F2FD' } };
      statusCell.font = { name: 'Arial', size: 10, color: { argb: 'FF0D47A1' }, bold: true };
    } else if (task.status === 'paused') {
      statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF3E0' } };
      statusCell.font = { name: 'Arial', size: 10, color: { argb: 'FFE65100' }, bold: true };
    } else {
      statusCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF5F5F5' } };
      statusCell.font = { name: 'Arial', size: 10, color: { argb: 'FF616161' }, bold: true };
    }
    
    row.getCell(5).value = formatMinutesExcel(task.estimatedMinutes);
    row.getCell(5).alignment = { vertical: 'middle', horizontal: 'right' };
    
    row.getCell(6).value = formatMinutesExcel(task.actualMinutes);
    row.getCell(6).alignment = { vertical: 'middle', horizontal: 'right' };
    
    const diff = (task.estimatedMinutes || 0) - (task.actualMinutes || 0);
    const diffText = diff >= 0 ? `+${formatMinutesExcel(diff)}` : `-${formatMinutesExcel(Math.abs(diff))}`;
    const diffCell = row.getCell(7);
    diffCell.value = diffText;
    diffCell.alignment = { vertical: 'middle', horizontal: 'right' };
    if (diff >= 0 && task.actualMinutes > 0) {
      diffCell.font = { name: 'Arial', size: 10, color: { argb: 'FF2E7D32' }, bold: true };
    } else if (diff < 0) {
      diffCell.font = { name: 'Arial', size: 10, color: { argb: 'FFC62828' }, bold: true };
    }
    
    const variance = task.estimatedMinutes > 0 ? ((diff / task.estimatedMinutes) * 100).toFixed(1) + '%' : 'N/A';
    row.getCell(8).value = variance;
    row.getCell(8).alignment = { vertical: 'middle', horizontal: 'right' };
    
    let comparisonResult = 'On Target';
    if (diff > 0 && task.actualMinutes > 0) comparisonResult = 'Faster Than Estimate';
    else if (diff < 0) comparisonResult = 'Slower Than Estimate';
    else if (task.actualMinutes === 0) comparisonResult = 'No Work Logged';
    
    const resultCell = row.getCell(9);
    resultCell.value = comparisonResult;
    resultCell.alignment = { vertical: 'middle', horizontal: 'center' };
    
    if (comparisonResult === 'Faster Than Estimate') {
      resultCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8F5E9' } };
      resultCell.font = { name: 'Arial', size: 10, color: { argb: 'FF2E7D32' }, bold: true };
    } else if (comparisonResult === 'Slower Than Estimate') {
      resultCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFEBEE' } };
      resultCell.font = { name: 'Arial', size: 10, color: { argb: 'FFC62828' }, bold: true };
    } else if (comparisonResult === 'On Target') {
      resultCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE3F2FD' } };
      resultCell.font = { name: 'Arial', size: 10, color: { argb: 'FF0D47A1' }, bold: true };
    }
    
    currentRow++;
  });

  // Freeze top title row
  dashSheet.views = [{ state: 'frozen', ySplit: 1 }];

  // ==========================================
  // SHEET 2: TIMELINE & GRANULAR LOGS
  // ==========================================
  const logSheet = workbook.addWorksheet('Timeline & Granular Logs');
  
  logSheet.columns = [
    { key: 'logA', width: 20 },
    { key: 'logB', width: 22 },
    { key: 'logC', width: 20 },
    { key: 'logD', width: 18 },
    { key: 'logE', width: 18 },
    { key: 'logF', width: 18 },
    { key: 'logG', width: 22 },
    { key: 'logH', width: 22 },
    { key: 'logI', width: 18 }
  ];
  
  // Timeline Banner
  logSheet.mergeCells('A1:I1');
  const logTitleCell = logSheet.getCell('A1');
  logTitleCell.value = `GRANULAR REPORT TIMELINE & LOGS: ${job.jobNumber || 'N/A'}`;
  logTitleCell.font = { name: 'Arial', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
  logTitleCell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF1976D2' }
  };
  logTitleCell.alignment = { vertical: 'middle', horizontal: 'center' };
  logSheet.getRow(1).height = 32;
  
  for (let col = 1; col <= 9; col++) {
    logSheet.getRow(1).getCell(col).border = {
      top: { style: 'medium', color: { argb: 'FF0D47A1' } },
      bottom: { style: 'medium', color: { argb: 'FF0D47A1' } },
      left: { style: 'medium', color: { argb: 'FF0D47A1' } },
      right: { style: 'medium', color: { argb: 'FF0D47A1' } }
    };
  }

  let currentLogRow = 3;
  styleSectionHeader(logSheet, currentLogRow, 'CHRONOLOGICAL WORK TIMELINE AUDIT');
  currentLogRow++;
  
  styleTableHeader(logSheet, currentLogRow);
  const logHeaderRow = logSheet.getRow(currentLogRow);
  logHeaderRow.getCell(1).value = 'Timestamp Date';
  logHeaderRow.getCell(2).value = 'Event Time';
  logHeaderRow.getCell(3).value = 'Employee';
  logHeaderRow.getCell(4).value = 'Event Type';
  logSheet.mergeCells(`E${currentLogRow}:I${currentLogRow}`);
  logHeaderRow.getCell(5).value = 'Action Details Description';
  logHeaderRow.getCell(5).alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  
  currentLogRow++;
  
  interface TimelineEvent {
    timestamp: Date;
    emp: string;
    type: string;
    desc: string;
  }
  
  const events: TimelineEvent[] = [];
  
  taskBreakdown.forEach((task: any) => {
    task.labor.forEach((log: any) => {
      events.push({
        timestamp: new Date(log.startTime),
        emp: log.employeeName,
        type: 'Task Started',
        desc: `Started working on task: "${task.taskName}"`
      });
      if (log.endTime) {
        const durationStr = formatMinutesExcel(log.duration);
        events.push({
          timestamp: new Date(log.endTime),
          emp: log.employeeName,
          type: 'Task Stopped',
          desc: `Stopped/paused task: "${task.taskName}" (Duration: ${durationStr})`
        });
      }
    });
  });
  
  events.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  
  events.forEach((evt, idx) => {
    const row = logSheet.getRow(currentLogRow);
    styleDataRow(row, currentLogRow, idx % 2 === 1);
    
    row.getCell(1).value = evt.timestamp.toLocaleDateString();
    row.getCell(1).alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    
    row.getCell(2).value = evt.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
    row.getCell(2).alignment = { vertical: 'middle', horizontal: 'center' };
    
    row.getCell(3).value = evt.emp;
    row.getCell(3).alignment = { vertical: 'middle', horizontal: 'left' };
    
    row.getCell(4).value = evt.type;
    row.getCell(4).alignment = { vertical: 'middle', horizontal: 'center' };
    
    logSheet.mergeCells(`E${currentLogRow}:I${currentLogRow}`);
    const descCell = row.getCell(5);
    descCell.value = evt.desc;
    descCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    
    for (let c = 5; c <= 9; c++) {
      row.getCell(c).border = {
        top: { style: 'thin', color: { argb: 'FFE0E0E0' } },
        bottom: { style: 'thin', color: { argb: 'FFE0E0E0' } },
        left: { style: 'thin', color: { argb: 'FFE0E0E0' } },
        right: { style: 'thin', color: { argb: 'FFE0E0E0' } }
      };
    }
    
    currentLogRow++;
  });
  
  currentLogRow++; // Blank
  
  styleSectionHeader(logSheet, currentLogRow, 'GRANULAR EMPLOYEE TASK DETAIL ENTRIES');
  currentLogRow++;
  
  styleTableHeader(logSheet, currentLogRow);
  const detailHeaderRow = logSheet.getRow(currentLogRow);
  detailHeaderRow.getCell(1).value = 'Employee Name';
  detailHeaderRow.getCell(1).alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  detailHeaderRow.getCell(2).value = 'Task Name';
  detailHeaderRow.getCell(2).alignment = { vertical: 'middle', horizontal: 'left' };
  detailHeaderRow.getCell(3).value = 'Category';
  detailHeaderRow.getCell(3).alignment = { vertical: 'middle', horizontal: 'left' };
  detailHeaderRow.getCell(4).value = 'Status';
  detailHeaderRow.getCell(4).alignment = { vertical: 'middle', horizontal: 'center' };
  detailHeaderRow.getCell(5).value = 'Est Minutes';
  detailHeaderRow.getCell(5).alignment = { vertical: 'middle', horizontal: 'right' };
  detailHeaderRow.getCell(6).value = 'Act Minutes';
  detailHeaderRow.getCell(6).alignment = { vertical: 'middle', horizontal: 'right' };
  detailHeaderRow.getCell(7).value = 'Start Time';
  detailHeaderRow.getCell(7).alignment = { vertical: 'middle', horizontal: 'left' };
  detailHeaderRow.getCell(8).value = 'End Time';
  detailHeaderRow.getCell(8).alignment = { vertical: 'middle', horizontal: 'left' };
  detailHeaderRow.getCell(9).value = 'Time Logged';
  detailHeaderRow.getCell(9).alignment = { vertical: 'middle', horizontal: 'right' };
  
  currentLogRow++;
  
  let logIdx = 0;
  taskBreakdown.forEach((task: any) => {
    task.labor.forEach((logItem: any) => {
      const row = logSheet.getRow(currentLogRow);
      styleDataRow(row, currentLogRow, logIdx % 2 === 1);
      
      row.getCell(1).value = logItem.employeeName;
      row.getCell(1).alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
      
      row.getCell(2).value = task.taskName;
      row.getCell(2).alignment = { vertical: 'middle', horizontal: 'left' };
      
      row.getCell(3).value = task.category ? task.category.replace('_', ' ').toUpperCase() : 'N/A';
      row.getCell(3).alignment = { vertical: 'middle', horizontal: 'left' };
      
      row.getCell(4).value = task.status.toUpperCase();
      row.getCell(4).alignment = { vertical: 'middle', horizontal: 'center' };
      
      row.getCell(5).value = task.estimatedMinutes;
      row.getCell(5).alignment = { vertical: 'middle', horizontal: 'right' };
      
      row.getCell(6).value = logItem.duration;
      row.getCell(6).alignment = { vertical: 'middle', horizontal: 'right' };
      
      row.getCell(7).value = formatDateExcel(logItem.startTime);
      row.getCell(7).alignment = { vertical: 'middle', horizontal: 'left' };
      
      row.getCell(8).value = formatDateExcel(logItem.endTime);
      row.getCell(8).alignment = { vertical: 'middle', horizontal: 'left' };
      
      row.getCell(9).value = formatMinutesExcel(logItem.duration);
      row.getCell(9).alignment = { vertical: 'middle', horizontal: 'right' };
      
      logIdx++;
      currentLogRow++;
    });
  });

  logSheet.views = [{ state: 'frozen', ySplit: 1 }];

  // ==========================================
  // SHEET 3: RAW DATA SNAPSHOT
  // ==========================================
  const rawSheet = workbook.addWorksheet('Raw Data');
  rawSheet.columns = [
    { header: 'Data Class Module', key: 'module', width: 22 },
    { header: 'Audit Serialized Record', key: 'record', width: 90 }
  ];
  
  rawSheet.addRow({ module: 'JOB DETAILS', record: JSON.stringify(job) });
  rawSheet.addRow({ module: 'KPI SUMMARY', record: JSON.stringify(summary) });
  rawSheet.addRow({ module: 'EMPLOYEES BREAKDOWN', record: JSON.stringify(employeeBreakdown) });
  rawSheet.addRow({ module: 'TASKS BREAKDOWN', record: JSON.stringify(taskBreakdown) });
  
  styleHeaderRow(rawSheet);
  
  return workbook;
};
