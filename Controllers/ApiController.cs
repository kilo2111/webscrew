using Microsoft.AspNetCore.Mvc;
using ScrewDashboard.Services;

namespace ScrewDashboard.Controllers
{
    [Route("api")]
    [ApiController]
    public class ApiController : ControllerBase
    {
        private readonly DatabaseService _db;
        private readonly AiAnalysisService _ai;

        public ApiController(DatabaseService db, AiAnalysisService ai)
        {
            _db = db;
            _ai = ai;
        }

        /// <summary>
        /// GET /api/filters - Lấy danh sách PN và Station
        /// </summary>
        [HttpGet("filters")]
        public async Task<IActionResult> GetFilters()
        {
            try
            {
                var (pns, stationsByPn) = await _db.GetFiltersAsync();
                return Ok(new { pns, stationsByPn });
            }
            catch (Exception ex)
            {
                return StatusCode(500, new { error = ex.Message });
            }
        }

        /// <summary>
        /// GET /api/query - Query dữ liệu bảng với date range + keyword
        /// </summary>
        [HttpGet("query")]
        public async Task<IActionResult> QueryTable(
            [FromQuery] string pn,
            [FromQuery] string station,
            [FromQuery] string? dateFrom = null,
            [FromQuery] string? dateTo = null,
            [FromQuery] string? keyword = null,
            [FromQuery] int page = 1,
            [FromQuery] int pageSize = 50)
        {
            try
            {
                if (string.IsNullOrEmpty(pn) || string.IsNullOrEmpty(station))
                    return BadRequest(new { error = "PN and Station are required." });

                var (rows, totalCount, columns) = await _db.QueryTableAsync(pn, station, dateFrom, dateTo, keyword, page, pageSize);
                var totalPages = (int)Math.Ceiling((double)totalCount / pageSize);

                return Ok(new
                {
                    columns,
                    rows,
                    totalCount,
                    totalPages,
                    currentPage = page,
                    pageSize,
                    tableName = $"{pn}_{station}_result"
                });
            }
            catch (Exception ex)
            {
                return StatusCode(500, new { error = ex.Message });
            }
        }
        
        /// <summary>
        /// GET /api/export/csv - Export CSV
        /// </summary>
        [HttpGet("export/csv")]
        public async Task<IActionResult> ExportCsv(
            [FromQuery] string pn,
            [FromQuery] string station,
            [FromQuery] string? dateFrom = null,
            [FromQuery] string? dateTo = null,
            [FromQuery] string? keyword = null)
        {
            try
            {
                if (string.IsNullOrEmpty(pn) || string.IsNullOrEmpty(station))
                    return BadRequest("PN and Station are required.");

                var csvBytes = await _db.ExportCsvAsync(pn, station, dateFrom, dateTo, keyword);
                var fileName = $"{pn}_{station}_result_{DateTime.Now:yyyyMMdd_HHmmss}.csv";
                return File(csvBytes, "text/csv", fileName);
            }
            catch (Exception ex)
            {
                return StatusCode(500, new { error = ex.Message });
            }
        }

        /// <summary>
        /// GET /api/charts/daily-ng - Tỉ lệ NG theo ngày (filter by date range)
        /// </summary>
        [HttpGet("charts/daily-ng")]
        public async Task<IActionResult> GetDailyNgRate(
            [FromQuery] string pn,
            [FromQuery] string station,
            [FromQuery] string? dateFrom = null,
            [FromQuery] string? dateTo = null)
        {
            try
            {
                if (string.IsNullOrEmpty(pn) || string.IsNullOrEmpty(station))
                    return BadRequest(new { error = "PN and Station are required." });

                var data = await _db.GetDailyNgRateAsync(pn, station, dateFrom, dateTo);
                return Ok(data);
            }
            catch (Exception ex)
            {
                return StatusCode(500, new { error = ex.Message });
            }
        }

        /// <summary>
        /// GET /api/charts/top-errors - Top 5 ERROR_CODE NG
        /// </summary>
        [HttpGet("charts/top-errors")]
        public async Task<IActionResult> GetTopNgErrors(
            [FromQuery] string pn,
            [FromQuery] string station,
            [FromQuery] string? dateFrom = null,
            [FromQuery] string? dateTo = null,
            [FromQuery] string? date = null)
        {
            try
            {
                if (string.IsNullOrEmpty(pn) || string.IsNullOrEmpty(station))
                    return BadRequest(new { error = "PN and Station are required." });

                var data = await _db.GetTopNgErrorCodesAsync(pn, station, dateFrom, dateTo, date);
                return Ok(data);
            }
            catch (Exception ex)
            {
                return StatusCode(500, new { error = ex.Message });
            }
        }

        /// <summary>
        /// GET /api/charts/summary - Thống kê tổng quan (filter by date range + keyword)
        /// </summary>
        [HttpGet("charts/summary")]
        public async Task<IActionResult> GetSummary(
            [FromQuery] string pn,
            [FromQuery] string station,
            [FromQuery] string? dateFrom = null,
            [FromQuery] string? dateTo = null,
            [FromQuery] string? keyword = null)
        {
            try
            {
                if (string.IsNullOrEmpty(pn) || string.IsNullOrEmpty(station))
                    return BadRequest(new { error = "PN and Station are required." });

                var data = await _db.GetSummaryStatsAsync(pn, station, dateFrom, dateTo, keyword);
                return Ok(data);
            }
            catch (Exception ex)
            {
                return StatusCode(500, new { error = ex.Message });
            }
        }

        /// <summary>
        /// GET /api/charts/hourly-trend - NG trend theo giờ
        /// </summary>
        [HttpGet("charts/hourly-trend")]
        public async Task<IActionResult> GetHourlyTrend(
            [FromQuery] string pn,
            [FromQuery] string station,
            [FromQuery] string? dateFrom = null,
            [FromQuery] string? dateTo = null,
            [FromQuery] string? date = null)
        {
            try
            {
                if (string.IsNullOrEmpty(pn) || string.IsNullOrEmpty(station))
                    return BadRequest(new { error = "PN and Station are required." });

                var data = await _db.GetNgTrendByHourAsync(pn, station, dateFrom, dateTo, date);
                return Ok(data);
            }
            catch (Exception ex)
            {
                return StatusCode(500, new { error = ex.Message });
            }
        }

        /// <summary>
        /// GET /api/detail - Lấy chi tiết screw data từ bảng {pn}_{station}_data theo SN + Start_Time
        /// </summary>
        [HttpGet("detail")]
        public async Task<IActionResult> GetSnDetail(
            [FromQuery] string pn,
            [FromQuery] string station,
            [FromQuery] string sn,
            [FromQuery] string startTime)
        {
            try
            {
                if (string.IsNullOrEmpty(pn) || string.IsNullOrEmpty(station)
                    || string.IsNullOrEmpty(sn) || string.IsNullOrEmpty(startTime))
                    return BadRequest(new { error = "pn, station, sn, startTime are required." });

                var (rows, columns) = await _db.GetSnDetailAsync(pn, station, sn, startTime);
                return Ok(new { columns, rows, tableName = $"{pn}_{station}_data" });
            }
            catch (Exception ex)
            {
                return StatusCode(500, new { error = ex.Message });
            }
        }

        // =============================================================
        // AI ANALYSIS ENDPOINTS
        // =============================================================

        /// <summary>
        /// POST /api/ai/analyze-current - Analyze current PN+Station table
        /// Exports data to Excel → sends to AI API → returns report
        /// </summary>
        [HttpPost("ai/analyze-current")]
        public async Task<IActionResult> AnalyzeCurrent([FromBody] AiAnalysisRequest request)
        {
            try
            {
                if (string.IsNullOrEmpty(request.Pn) || string.IsNullOrEmpty(request.Station))
                    return BadRequest(new { error = "PN and Station are required." });

                var report = await _ai.AnalyzeSingleTableAsync(
                    request.Pn, request.Station, request.DateFrom, request.DateTo);

                return Ok(new { report, tableName = $"{request.Pn}_{request.Station}_result" });
            }
            catch (HttpRequestException ex)
            {
                return StatusCode(502, new { error = $"AI API connection failed: {ex.Message}" });
            }
            catch (TaskCanceledException)
            {
                return StatusCode(504, new { error = "AI API request timed out (max 10 minutes)." });
            }
            catch (Exception ex)
            {
                return StatusCode(500, new { error = ex.Message });
            }
        }

        /// <summary>
        /// POST /api/ai/analyze-all - Analyze ALL _result tables
        /// Merges all data → Excel → sends to AI API → returns report
        /// </summary>
        [HttpPost("ai/analyze-all")]
        public async Task<IActionResult> AnalyzeAll([FromBody] AiAnalysisRequest request)
        {
            try
            {
                var report = await _ai.AnalyzeAllTablesAsync(request.DateFrom, request.DateTo);
                return Ok(new { report, scope = "all_tables" });
            }
            catch (HttpRequestException ex)
            {
                return StatusCode(502, new { error = $"AI API connection failed: {ex.Message}" });
            }
            catch (TaskCanceledException)
            {
                return StatusCode(504, new { error = "AI API request timed out (max 10 minutes)." });
            }
            catch (Exception ex)
            {
                return StatusCode(500, new { error = ex.Message });
            }
        }
    }

    /// <summary>
    /// Request model for AI analysis
    /// </summary>
    public class AiAnalysisRequest
    {
        public string? Pn { get; set; }
        public string? Station { get; set; }
        public string? DateFrom { get; set; }
        public string? DateTo { get; set; }
    }
   
}
