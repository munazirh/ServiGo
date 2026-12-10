const ALLOWED_TRANSITIONS = {
  pending: new Set(["pending", "assigned", "cancelled"]),
  assigned: new Set(["assigned", "completed", "cancelled", "pending"]),
  completed: new Set(["completed"]),
  cancelled: new Set(["cancelled"]),
};

function isValidBookingTransition(fromStatus, toStatus) {
  const allowed = ALLOWED_TRANSITIONS[fromStatus];
  if (!allowed) return false;
  return allowed.has(toStatus);
}

function getTransitionError(fromStatus, toStatus) {
  if (fromStatus === "completed") {
    return "Completed bookings are terminal and cannot be modified.";
  }
  if (fromStatus === "cancelled") {
    return "Cancelled bookings are closed and cannot change status.";
  }
  return `Cannot transition booking from "${fromStatus}" to "${toStatus}".`;
}

module.exports = {
  ALLOWED_TRANSITIONS,
  isValidBookingTransition,
  getTransitionError,
};
