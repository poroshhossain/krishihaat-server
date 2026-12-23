import type { Request, Response } from "express";
import { adminService } from "./admin.service.js";
import type { ListBatchesQuery, ListPaymentsQuery, ListUsersQuery } from "./admin.validation.js";

const queryOf = <T>(res: Response): T => (res.locals.validatedQuery ?? {}) as T;
const wantsPaging = (query: { page?: number; limit?: number }) =>
  query.page !== undefined || query.limit !== undefined;

export const adminController = {
  async listUsers(_req: Request, res: Response): Promise<Response> {
    const query = queryOf<ListUsersQuery>(res);
    return res.json(
      wantsPaging(query)
        ? await adminService.listUsersPage(query)
        : await adminService.listUsers(query),
    );
  },

  async verifyUser(req: Request, res: Response): Promise<Response> {
    const user = await adminService.setOperatorVerification(
      String(req.params.id),
      req.body.isVerified,
    );
    return res.json(user);
  },

  async listBatches(_req: Request, res: Response): Promise<Response> {
    const query = queryOf<ListBatchesQuery>(res);
    return res.json(
      wantsPaging(query)
        ? await adminService.listBatchesPage(query)
        : await adminService.listBatches(query),
    );
  },

  async listPayments(_req: Request, res: Response): Promise<Response> {
    const query = queryOf<ListPaymentsQuery>(res);
    return res.json(
      wantsPaging(query)
        ? await adminService.listPaymentsPage(query)
        : await adminService.listPayments(query),
    );
  },

  async stats(_req: Request, res: Response): Promise<Response> {
    return res.json(await adminService.stats());
  },
};
