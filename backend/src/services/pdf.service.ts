import PDFDocument from 'pdfkit';
import type { Response } from 'express';
import { Job } from '../models/job.model.js';
import { JobTasks } from '../models/jobTasks.model.js';

export const generateWorkOrderPDF = async (jobId: string, res: Response) => {
  try {
    const job = await Job.findById(jobId).populate('createdBy', 'name');

    if (!job) {
      res.status(404).send('Job not found');
      return;
    }

    const jobTasksDoc = await JobTasks.findOne({ jobId }).populate('tasks.taskId');
    const rawTasks = (jobTasksDoc?.tasks || []).map((t: any) => t.taskId).filter(Boolean);
    const taskMap = new Map();
    rawTasks.forEach((t: any) => {
      if (t?._id && !taskMap.has(t._id.toString())) {
        taskMap.set(t._id.toString(), t);
      }
    });
    const tasks = Array.from(taskMap.values());

    const doc = new PDFDocument({ margin: 50 });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename=work_order_${job.jobNumber}.pdf`);

    doc.pipe(res);

    doc.fontSize(20).text('Remorques Labelle', { align: 'center' });
    doc.moveDown();
    doc.fontSize(16).text(`Work Order: ${job.jobNumber}`, { align: 'center' });
    doc.moveDown();

    doc.fontSize(12);
    const createdBy = job.createdBy as any;
    doc.text(`Created By: ${createdBy?.name || 'Unknown'}`);
    doc.text(`Trailer: ${job.trailerBrand} - SN: ${job.trailerSerial}`);
    doc.text(`Category: ${job.category}`);
    doc.text(`Status: ${job.status}`);
    doc.moveDown();

    doc.fontSize(14).text('Tasks:', { underline: true });
    doc.moveDown(0.5);

    tasks.forEach((task: any, i: number) => {
      doc.fontSize(12).text(`[   ] ${i + 1}. ${task.name} (Est: ${task.estimatedMinutes || 'N/A'} mins)`);
    });

    doc.moveDown(2);
    doc.text('Signature: ___________________________');

    doc.end();
  } catch (error) {
    console.error('Error generating PDF', error);
    if (!res.headersSent) {
      res.status(500).send('Error generating PDF');
    }
  }
};
