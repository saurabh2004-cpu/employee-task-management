import type { Request, Response } from 'express';
import { TrailerBrand } from '../models/trailerBrand.model.js';
import { Job } from '../models/job.model.js';
import { z } from 'zod';

export const trailerBrandSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100, 'Name must be at most 100 characters'),
  }),
});

export const createTrailerBrand = async (req: Request, res: Response): Promise<void> => {
  try {
    const { name } = req.body;
    
    // Check duplicate name manually since slug handles E11000
    const existing = await TrailerBrand.findOne({ name: { $regex: new RegExp(`^${name}$`, 'i') } });
    if (existing) {
      res.status(400).json({ success: false, message: 'Trailer brand name already exists' });
      return;
    }

    const brand = new TrailerBrand({ name });
    await brand.save(); // validation pre hook will generate slug
    
    res.status(201).json({ success: true, message: 'Trailer brand created successfully', data: brand });
  } catch (error: any) {
    if (error.code === 11000) {
       res.status(400).json({ success: false, message: 'Trailer brand with this slug already exists' });
       return;
    }
    res.status(500).json({ success: false, message: 'Internal server error creating trailer brand' });
  }
};

export const getTrailerBrands = async (req: Request, res: Response): Promise<void> => {
  try {
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 20;
    const search = (req.query.search as string) || '';
    const sortField = (req.query.sort as string) || 'name';
    const sortOrder = req.query.order === 'desc' ? -1 : 1;

    const filter: any = {};
    if (search) {
      filter.name = { $regex: search, $options: 'i' };
    }

    const skip = (page - 1) * limit;

    const [brands, total] = await Promise.all([
      TrailerBrand.find(filter)
        .sort({ [sortField]: sortOrder })
        .skip(skip)
        .limit(limit),
      TrailerBrand.countDocuments(filter)
    ]);

    res.status(200).json({
      success: true,
      data: brands,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error fetching trailer brands' });
  }
};

export const getTrailerBrandById = async (req: Request, res: Response): Promise<void> => {
  try {
    const brand = await TrailerBrand.findById(req.params.id);
    if (!brand) {
      res.status(404).json({ success: false, message: 'Trailer brand not found' });
      return;
    }
    res.status(200).json({ success: true, data: brand });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error fetching trailer brand' });
  }
};

export const updateTrailerBrand = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { name } = req.body;

    const brand = await TrailerBrand.findById(id);
    if (!brand) {
      res.status(404).json({ success: false, message: 'Trailer brand not found' });
      return;
    }

    // Check duplicate
    const existing = await TrailerBrand.findOne({ name: { $regex: new RegExp(`^${name}$`, 'i') }, _id: { $ne: id } });
    if (existing) {
      res.status(400).json({ success: false, message: 'Trailer brand name already exists' });
      return;
    }

    brand.name = name;
    await brand.save(); // pre('validate') recalculates slug
    
    res.status(200).json({ success: true, message: 'Trailer brand updated successfully', data: brand });
  } catch (error: any) {
    if (error.code === 11000) {
       res.status(400).json({ success: false, message: 'Trailer brand with this slug already exists' });
       return;
    }
    res.status(500).json({ success: false, message: 'Internal server error updating trailer brand' });
  }
};

export const deleteTrailerBrand = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    
    const brand = await TrailerBrand.findById(id);
    if (!brand) {
      res.status(404).json({ success: false, message: 'Trailer brand not found' });
      return;
    }

    // Usage check (Job saves trailerBrand as the brand name directly)
    const usageCount = await Job.countDocuments({ trailerBrand: brand.name as any });
    if (usageCount > 0) {
      res.status(400).json({ success: false, message: 'Cannot delete brand because it is used by jobs' });
      return;
    }

    await TrailerBrand.findByIdAndDelete(id);
    res.status(200).json({ success: true, message: 'Trailer brand deleted successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error deleting trailer brand' });
  }
};
