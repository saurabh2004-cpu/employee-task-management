import type { Request, Response } from 'express';
import { getCalendarTimeline, generateICS } from '../services/calendar.service.js';

export const getDayView = async (req: Request, res: Response): Promise<void> => {
  try {
    const { date, startDate, endDate, calendarType, role } = req.query;

    let start = new Date();
    let end = new Date();

    if (startDate && endDate) {
      start = new Date(startDate as string);
      end = new Date(endDate as string);
    } else if (date) {
      start = new Date(date as string);
      end = new Date(date as string);
    } else {
      res.status(400).json({ success: false, message: 'Missing date parameters' });
      return;
    }

    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      res.status(400).json({ success: false, message: 'Invalid date format' });
      return;
    }

    const filterType = (calendarType as string) || (role as string);
    const calendarData = await getCalendarTimeline(start, end, filterType);

    res.status(200).json({
      success: true,
      data: calendarData
    });
  } catch (error) {
    console.error('Error in getDayView:', error);
    res.status(500).json({ success: false, message: 'Internal server error generating calendar' });
  }
};

export const exportCalendar = async (req: Request, res: Response): Promise<void> => {
  try {
    const { employeeId, startDate, endDate } = req.query;

    if (!employeeId || !startDate || !endDate) {
      res.status(400).json({ success: false, message: 'Missing employeeId, startDate, or endDate' });
      return;
    }

    const start = new Date(startDate as string);
    const end = new Date(endDate as string);

    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      res.status(400).json({ success: false, message: 'Invalid date format' });
      return;
    }

    const icsContent = await generateICS(employeeId as string, start, end);

    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="calendar-${employeeId}.ics"`);
    res.send(icsContent);
  } catch (error: any) {
    console.error('Error in exportCalendar:', error);
    res.status(500).json({ success: false, message: error.message || 'Internal server error exporting calendar' });
  }
};
