using Microsoft.AspNetCore.Mvc;

namespace ScrewDashboard.Controllers
{
    public class HomeController : Controller
    {
        public IActionResult Index()
        {
            return View();
        }
    }
}
