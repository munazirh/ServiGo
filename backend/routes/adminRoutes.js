const { router, auth } = require("./admin/shared");
require("./admin/uploads");
router.use(auth);
require("./admin/analytics");
require("./admin/services");
require("./admin/products");
require("./admin/bookings");
require("./admin/technicians");
require("./admin/people");
require("./admin/support");
require("./admin/tickets");
require("./admin/payments");

module.exports = router;
