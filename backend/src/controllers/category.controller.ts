import type { Request, Response } from 'express';
import { Category } from '../models/category.model.js';
import { Job } from '../models/job.model.js';
import { TaskLibrary } from '../models/taskLibrary.model.js';
import { z } from 'zod';

export const categorySchema = z.object({
  body: z.object({
    name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100, 'Name must be at most 100 characters'),
  }),
});

export const createCategory = async (req: Request, res: Response): Promise<void> => {
  try {
    const { name } = req.body;
    
    // Check duplicate name manually
    const existing = await Category.findOne({ name: { $regex: new RegExp(`^${name}$`, 'i') } });
    if (existing) {
      res.status(400).json({ success: false, message: 'Category name already exists' });
      return;
    }

    const category = new Category({ name });
    await category.save(); // validation pre hook will generate slug
    
    res.status(201).json({ success: true, message: 'Category created successfully', data: category });
  } catch (error: any) {
    if (error.code === 11000) {
       res.status(400).json({ success: false, message: 'Category with this slug already exists' });
       return;
    }
    res.status(500).json({ success: false, message: 'Internal server error creating category' });
  }
};

export const getCategories = async (req: Request, res: Response): Promise<void> => {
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

    const [categories, total] = await Promise.all([
      Category.find(filter)
        .sort({ [sortField]: sortOrder })
        .skip(skip)
        .limit(limit),
      Category.countDocuments(filter)
    ]);

    res.status(200).json({
      success: true,
      data: categories,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error fetching categories' });
  }
};

export const getCategoryById = async (req: Request, res: Response): Promise<void> => {
  try {
    const category = await Category.findById(req.params.id);
    if (!category) {
      res.status(404).json({ success: false, message: 'Category not found' });
      return;
    }
    res.status(200).json({ success: true, data: category });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error fetching category' });
  }
};

export const updateCategory = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { name } = req.body;

    const category = await Category.findById(id);
    if (!category) {
      res.status(404).json({ success: false, message: 'Category not found' });
      return;
    }

    // Check duplicate
    const existing = await Category.findOne({ name: { $regex: new RegExp(`^${name}$`, 'i') }, _id: { $ne: id } });
    if (existing) {
      res.status(400).json({ success: false, message: 'Category name already exists' });
      return;
    }

    category.name = name;
    await category.save(); // pre('validate') recalculates slug
    
    res.status(200).json({ success: true, message: 'Category updated successfully', data: category });
  } catch (error: any) {
    if (error.code === 11000) {
       res.status(400).json({ success: false, message: 'Category with this slug already exists' });
       return;
    }
    res.status(500).json({ success: false, message: 'Internal server error updating category' });
  }
};

export const deleteCategory = async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    
    const category = await Category.findById(id);
    if (!category) {
      res.status(404).json({ success: false, message: 'Category not found' });
      return;
    }

    // Usage check (Job and TaskLibrary save category as the slug directly, e.g. "customer_repair")
    const jobUsage = await Job.countDocuments({ category: category.slug as any });
    if (jobUsage > 0) {
      res.status(400).json({ success: false, message: 'Cannot delete category because it is used by jobs' });
      return;
    }

    const taskUsage = await TaskLibrary.countDocuments({ category: category.slug as any });
    if (taskUsage > 0) {
      res.status(400).json({ success: false, message: 'Cannot delete category because it is used by tasks in the Task Library' });
      return;
    }

    await Category.findByIdAndDelete(id);
    res.status(200).json({ success: true, message: 'Category deleted successfully' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Internal server error deleting category' });
  }
};
