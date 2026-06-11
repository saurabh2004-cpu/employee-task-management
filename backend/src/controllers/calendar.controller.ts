import type { Request, Response } from 'express';
import { getCalendarDayView } from '../services/calendar.service.js';

export const getDayView = async (req: Request, res: Response): Promise<void> => {
  try {
    const { date } = req.query;

    if (!date || typeof date !== 'string') {
      res.status(400).json({ success: false, message: 'Missing or invalid date query parameter' });
      return;
    }

    const targetDate = new Date(date);
    if (isNaN(targetDate.getTime())) {
      res.status(400).json({ success: false, message: 'Invalid date format' });
      return;
    }

    const calendarData = await getCalendarDayView(targetDate);

    res.status(200).json({
      success: true,
      data: calendarData
    });
  } catch (error) {
    console.error('Error in getDayView:', error);
    res.status(500).json({ success: false, message: 'Internal server error generating calendar' });
  }
};
