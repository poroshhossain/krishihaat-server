import type { Request, Response } from "express";
import { adminService } from "./admin.service.js";
import type { ListBatchesQuery, ListPaymentsQuery, ListUsersQuery } from "./admin.validation.js";

const queryOf = <T>(res: Response): T => (res.locals.validatedQuery ?? {}) as T;

export const adminController = {
  async listUsers(_req: Request, res: Response): Promise<Response> {
    return res.json(await adminService.listUsers(queryOf<ListUsersQuery>(res)));
  },

  async verifyUser(req: Request, res: Response): Promise<Response> {
    const user = await adminService.setOperatorVerification(
      String(req.params.id),
      req.body.isVerified,
    );
    return res.json(user);
  },

  async listBatches(_req: Request, res: Response): Promise<Response> {
    return res.json(await adminService.listBatches(queryOf<ListBatchesQuery>(res)));
  },

  async listPayments(_req: Request, res: Response): Promise<Response> {
    return res.json(await adminService.listPayments(queryOf<ListPaymentsQuery>(res)));
  },

  async stats(_req: Request, res: Response): Promise<Response> {
    return res.json(await adminService.stats());
  },
};
