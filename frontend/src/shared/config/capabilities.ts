import type { RawRole, Role } from "../../types";

export interface StaffCapabilities {
  canViewDashboard: boolean;
  canViewBookings: boolean;
  canPhoneBooking: boolean;
  canViewCatalog: boolean;
  canManageServices: boolean;
  canManageProducts: boolean;
  canViewTechnicians: boolean;
  canManageTechnicians: boolean;
  canViewTechnicianDocs: boolean;
  canViewCustomers: boolean;
  canBlockUsers: boolean;
  canManageStaff: boolean;
  canViewTickets: boolean;
  canViewReports: boolean;
  canGlobalSearchCatalog: boolean;
  canViewPayments: boolean;
  canManagePayments: boolean;
  canSettleCash: boolean;
}

export function getStaffCapabilities(role: Role | RawRole | string | undefined): StaffCapabilities {
  const isAdmin = role === "admin";
  const isStaff = isAdmin || role === "support";
  return {
    canViewDashboard: isAdmin,
    canViewBookings: isStaff,
    canPhoneBooking: isStaff,
    canViewCatalog: isAdmin,
    canManageServices: isAdmin,
    canManageProducts: isAdmin,
    canViewTechnicians: isStaff,
    canManageTechnicians: isAdmin,
    canViewTechnicianDocs: isAdmin,
    canViewCustomers: isStaff,
    canBlockUsers: isAdmin,
    canManageStaff: isAdmin,
    canViewTickets: isStaff,
    canViewReports: isAdmin,
    canGlobalSearchCatalog: isAdmin,
    canViewPayments: isStaff,
    canManagePayments: isAdmin,
    canSettleCash: isAdmin,
  };
}
