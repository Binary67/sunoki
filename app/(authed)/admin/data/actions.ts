"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdminUser } from "@/src/lib/admin-auth";
import { insertAuditLog } from "@/src/lib/admin-data/audit";
import {
  isEditableTableName,
  type EditableTableName,
} from "@/src/lib/admin-data/definitions";
import {
  createAdminRow,
  deleteFacility,
  deleteAdminRow,
  updateAdminRow,
  updateUserPassword,
} from "@/src/lib/admin-data/mutations";
import { clearSessionCookie, revokeUserSessions } from "@/src/lib/auth";
import { clearUserLoginLock } from "@/src/lib/login-attempts";

const USERS_DATA_PATH = "/admin/data/users";
const FACILITIES_DATA_PATH = "/admin/data/facilities";
const BOOKING_COUNTS_PATH = "/admin/data/booking-counts";
const GUEST_PROFILE_PATH = "/admin/guest-profile";
const GUEST_PROFILE_DETAIL_PATH = "/admin/guest-profile/[id]";
const PACKAGES_DATA_PATH = "/admin/data/packages";
const AUDIT_PATH = "/admin/audit-log";
const KITCHEN_PATH = "/admin/kitchen";

export async function createAdminRowAction(formData: FormData): Promise<void> {
  const tableName = getTableName(formData);
  if (!tableName) redirectWithMessage(null, "error", "Choose a valid table.");
  const createMode = getCreateMode(formData);

  const user = await requireAdminUser();
  const result = createAdminRow(user, tableName, formData);
  if (result.ok) {
    revalidatePath(getDataPath(tableName));
    revalidatePath(AUDIT_PATH);
    revalidateRelatedPaths(tableName);
  }
  const showCreate =
    !result.ok &&
    (tableName === "facilities" ||
      tableName === "package_service_entitlements" ||
      isBookingTable(tableName));
  redirectWithMessage(
    tableName,
    result.ok ? "success" : "error",
    result.message,
    undefined,
    createMode,
    undefined,
    undefined,
    showCreate,
  );
}

export async function updateAdminRowAction(formData: FormData): Promise<void> {
  const tableName = getTableName(formData);
  if (!tableName) redirectWithMessage(null, "error", "Choose a valid table.");

  const rowId = getRowId(formData);
  const user = await requireAdminUser();
  const result = updateAdminRow(user, tableName, rowId, formData);
  if (result.ok) {
    revalidatePath(getDataPath(tableName));
    revalidatePath(AUDIT_PATH);
    revalidateRelatedPaths(tableName);
  }
  redirectWithMessage(
    tableName,
    result.ok ? "success" : "error",
    result.message,
    result.ok ? undefined : rowId,
  );
}

export async function updateUserPasswordAction(
  formData: FormData,
): Promise<void> {
  const userId = getUserId(formData);
  const user = await requireAdminUser();
  const result = updateUserPassword(user, userId, formData);

  if (result.ok) {
    revalidatePath(USERS_DATA_PATH);
    revalidatePath(AUDIT_PATH);
  }

  redirectWithMessage(
    "users",
    result.ok ? "success" : "error",
    result.message,
    undefined,
    undefined,
    "accounts",
    result.ok ? undefined : userId,
  );
}

export async function deleteAdminRowAction(formData: FormData): Promise<void> {
  const tableName = getTableName(formData);
  if (!tableName) redirectWithMessage(null, "error", "Choose a valid table.");

  const rowId = getRowId(formData);
  const user = await requireAdminUser();
  const result = deleteAdminRow(user, tableName, rowId);
  if (result.ok) {
    revalidatePath(getDataPath(tableName));
    revalidatePath(AUDIT_PATH);
    revalidateRelatedPaths(tableName);
  }
  redirectWithMessage(tableName, result.ok ? "success" : "error", result.message);
}

export async function deleteFacilityAction(formData: FormData): Promise<void> {
  const facilityId = getFacilityId(formData);
  const confirmation = getConfirmation(formData);
  const user = await requireAdminUser();
  const result = deleteFacility(user, facilityId, confirmation);

  if (result.ok) {
    revalidatePath(FACILITIES_DATA_PATH);
    revalidatePath(AUDIT_PATH);
    revalidateRelatedPaths("facilities");
  }

  const params = new URLSearchParams();
  params.set("tab", "content");
  params.set(result.ok ? "success" : "error", result.message);
  if (!result.ok && Number.isInteger(facilityId) && facilityId > 0) {
    params.set("delete", String(facilityId));
  }
  redirect(`${FACILITIES_DATA_PATH}?${params.toString()}`);
}

export async function revokeUserSessionsAction(formData: FormData): Promise<void> {
  const targetUserId = getUserId(formData);
  const user = await requireAdminUser();
  const result = revokeUserSessions(user, targetUserId);

  if (result.ok) {
    insertAuditLog(
      user,
      "update",
      "users",
      result.targetUser.id,
      { active_sessions: result.beforeCount },
      { active_sessions: result.afterCount },
    );
    revalidatePath(USERS_DATA_PATH);
    revalidatePath(AUDIT_PATH);

    if (result.targetUser.id === user.id) {
      await clearSessionCookie();
      redirect("/login");
    }
  }

  redirectWithMessage(
    "users",
    result.ok ? "success" : "error",
    result.message,
    undefined,
    undefined,
    "access",
  );
}

export async function clearLoginLockAction(formData: FormData): Promise<void> {
  const targetUserId = getUserId(formData);
  const user = await requireAdminUser();
  const result = clearUserLoginLock(user, targetUserId);

  if (result.ok) {
    if (result.beforeLockedUntil) {
      insertAuditLog(
        user,
        "update",
        "users",
        result.targetUser.id,
        { login_locked_until: result.beforeLockedUntil },
        { login_locked_until: result.afterLockedUntil },
      );
    }
    revalidatePath(USERS_DATA_PATH);
    revalidatePath(AUDIT_PATH);
  }

  redirectWithMessage(
    "users",
    result.ok ? "success" : "error",
    result.message,
    undefined,
    undefined,
    "access",
  );
}

function getTableName(formData: FormData): EditableTableName | null {
  const raw = formData.get("tableName");
  return typeof raw === "string" && isEditableTableName(raw) ? raw : null;
}

function getRowId(formData: FormData): number {
  const raw = formData.get("rowId");
  return typeof raw === "string" ? Number(raw) : NaN;
}

function getUserId(formData: FormData): number {
  const raw = formData.get("userId");
  return typeof raw === "string" ? Number(raw) : NaN;
}

function getFacilityId(formData: FormData): number {
  const raw = formData.get("facilityId");
  return typeof raw === "string" ? Number(raw) : NaN;
}

function getConfirmation(formData: FormData): string {
  const raw = formData.get("confirmation");
  return typeof raw === "string" ? raw : "";
}

function getCreateMode(formData: FormData): "admin" | null {
  const raw = formData.get("createMode");
  return raw === "admin" ? raw : null;
}

function revalidateRelatedPaths(tableName: EditableTableName): void {
  if (tableName === "facilities" || tableName === "facility_bookings") {
    revalidatePath("/");
    revalidatePath(BOOKING_COUNTS_PATH);
    revalidatePath(GUEST_PROFILE_PATH);
    revalidatePath(GUEST_PROFILE_DETAIL_PATH, "page");
  }
  if (tableName === "guest_service_bookings") {
    revalidatePath("/");
    revalidatePath(KITCHEN_PATH);
  }
}

function isBookingTable(tableName: EditableTableName): boolean {
  return tableName === "facility_bookings" || tableName === "guest_service_bookings";
}

function redirectWithMessage(
  tableName: EditableTableName | null,
  tone: "error" | "success",
  message: string,
  editId?: number,
  createMode?: "admin" | null,
  requestedTab?: string,
  passwordId?: number,
  showCreate?: boolean,
): never {
  const params = new URLSearchParams();
  params.set("tab", getDataTab(tableName, requestedTab));
  if (tableName === "users" && createMode) {
    params.set("create", createMode);
  }
  if (showCreate) {
    params.set("new", "1");
  }
  if (editId && Number.isInteger(editId) && editId > 0) {
    params.set("edit", String(editId));
  }
  if (passwordId && Number.isInteger(passwordId) && passwordId > 0) {
    params.set("password", String(passwordId));
  }
  params.set(tone, message);
  redirect(`${getDataPath(tableName)}?${params.toString()}`);
}

function getDataPath(tableName: EditableTableName | null): string {
  if (tableName === "users" || tableName === null) return USERS_DATA_PATH;
  if (
    tableName === "package_service_entitlements" ||
    tableName === "service_booking_limits" ||
    tableName === "guest_service_bookings"
  ) {
    return PACKAGES_DATA_PATH;
  }
  return FACILITIES_DATA_PATH;
}

function getDataTab(
  tableName: EditableTableName | null,
  requestedTab: string | undefined,
): string {
  if (tableName === "users" || tableName === null) {
    return requestedTab === "access" ? "access" : "accounts";
  }

  switch (tableName) {
    case "facilities":
      return "content";
    case "facility_bookings":
      return "bookings";
    case "guest_service_bookings":
      return "service-bookings";
    case "service_booking_limits":
      return "booking-limits";
    case "package_service_entitlements":
      return "service-quantities";
  }
}
