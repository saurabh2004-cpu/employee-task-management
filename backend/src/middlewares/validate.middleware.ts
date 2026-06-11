import type { Request, Response, NextFunction } from 'express';
import { ZodError, type ZodTypeAny } from 'zod';

export const validateRequest = (schema: ZodTypeAny) => {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await schema.parseAsync({
        body: req.body,
        query: req.query,
        params: req.params,
      });
      next();
    } catch (error) {
      if (error instanceof ZodError) {
        console.error('Zod Validation Error:', error.issues);
        res.status(400).json({
          success: false,
          message: 'Validation failed',
          errors: (error as ZodError).issues,
        });
        return;
      }
      next(error);
    }
  };
};
