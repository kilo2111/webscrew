using MySqlConnector;
using Dapper;
using System.Data;
using System.Net.Http.Headers;
using ClosedXML.Excel;

namespace ScrewDashboard.Services
{
    public class AiAnalysisService
    {
        private readonly string _connectionString;
        private readonly string _aiBaseUrl;
        private readonly HttpClient _http;
        private readonly DatabaseService _db;

        public AiAnalysisService(IConfiguration configuration, DatabaseService db)
        {
            _connectionString = configuration.GetConnectionString("MySQL")
                ?? throw new InvalidOperationException("MySQL connection string not found.");
            _aiBaseUrl = configuration.GetValue<string>("AiApiUrl") ?? "http://10.162.30.178:5000";
            _db = db;
            _http = new HttpClient { Timeout = TimeSpan.FromMinutes(10) };
        }

        private IDbConnection CreateConnection() => new MySqlConnection(_connectionString);

        /// <summary>
        /// Analyze a single PN+Eqpid with date filter — tự động UNION ALL các bảng monthly
        /// Export data to Excel in-memory → send to AI API → return report text
        /// </summary>
        public async Task<string> AnalyzeSingleTableAsync(
            string pn, string station,
            string? dateFrom = null, string? dateTo = null)
        {
            var tables = await _db.GetRelevantTableNamesAsync(pn, station, dateFrom, dateTo);
            if (tables.Count == 0)
                return $"Error: No tables found for '{pn}_{station}_result_*' in the selected date range.";

            var allRows = new List<Dictionary<string, object>>();
            foreach (var tableName in tables)
                allRows.AddRange(await QueryAllRowsAsync(tableName, dateFrom, dateTo));

            if (allRows.Count == 0)
                return "No data found for the selected filters.";

            var label = $"{pn}_{station}_result";
            var excelBytes = ExportToExcel(allRows, label);
            return await SendToAiApiAsync(excelBytes, $"{label}.xlsx");
        }

        /// <summary>
        /// Analyze ALL tables with _result suffix with date filter
        /// Merge all data into one Excel → send to AI API → return report text
        /// </summary>
        public async Task<string> AnalyzeAllTablesAsync(
            string? dateFrom = null, string? dateTo = null)
        {
            var tables = await _db.GetTableNamesAsync();
            if (tables.Count == 0)
                return "No result tables found in database.";

            var allRows = new List<Dictionary<string, object>>();
            var errors = new List<string>();

            foreach (var tableName in tables)
            {
                try
                {
                    var (pn, station) = _db.ParseTableName(tableName);
                    var rows = await QueryAllRowsAsync(tableName, dateFrom, dateTo);
                    
                    // Add PN and Eqpid columns to each row for identification
                    foreach (var row in rows)
                    {
                        row["_PN"] = pn;
                        row["_Eqpid"] = station;
                        row["_Table"] = tableName;
                    }
                    allRows.AddRange(rows);
                }
                catch (Exception ex)
                {
                    errors.Add($"{tableName}: {ex.Message}");
                }
            }

            if (allRows.Count == 0)
            {
                var msg = "No data found across all tables for the selected date range.";
                if (errors.Count > 0)
                    msg += "\nErrors: " + string.Join("; ", errors);
                return msg;
            }

            // Export to Excel in-memory
            var excelBytes = ExportToExcel(allRows, "all_tables_combined");

            // Send to AI API
            var report = await SendToAiApiAsync(excelBytes, "all_tables_combined.xlsx");

            if (errors.Count > 0)
                report += $"\n\n⚠️ Skipped {errors.Count} table(s) due to errors: {string.Join("; ", errors)}";

            return report;
        }

        /// <summary>
        /// Query all rows from a table with optional date filter
        /// </summary>
        private async Task<List<Dictionary<string, object>>> QueryAllRowsAsync(
            string tableName, string? dateFrom, string? dateTo)
        {
            using var conn = CreateConnection();

            var conditions = new List<string>();
            var parameters = new DynamicParameters();

            if (!string.IsNullOrEmpty(dateFrom))
            {
                conditions.Add("DATE(Start_Time) >= @DateFrom");
                parameters.Add("DateFrom", dateFrom);
            }
            if (!string.IsNullOrEmpty(dateTo))
            {
                conditions.Add("DATE(Start_Time) <= @DateTo");
                parameters.Add("DateTo", dateTo);
            }

            var whereClause = conditions.Count > 0
                ? "WHERE " + string.Join(" AND ", conditions)
                : "";

            var sql = $"SELECT * FROM `{tableName}` {whereClause} ORDER BY id";
            var rows = (await conn.QueryAsync(sql, parameters))
                .Select(r => ((IDictionary<string, object>)r).ToDictionary(k => k.Key, k => k.Value))
                .ToList();

            return rows;
        }

        /// <summary>
        /// Export list of dictionaries to Excel bytes using ClosedXML
        /// </summary>
        private byte[] ExportToExcel(List<Dictionary<string, object>> rows, string sheetName)
        {
            using var workbook = new XLWorkbook();
            
            // Sanitize sheet name (max 31 chars, no special chars)
            var safeName = sheetName.Length > 31 ? sheetName[..31] : sheetName;
            safeName = safeName.Replace("[", "").Replace("]", "")
                               .Replace(":", "").Replace("*", "")
                               .Replace("?", "").Replace("/", "")
                               .Replace("\\", "");
            if (string.IsNullOrWhiteSpace(safeName)) safeName = "Data";

            var worksheet = workbook.Worksheets.Add(safeName);

            if (rows.Count == 0)
            {
                worksheet.Cell(1, 1).Value = "No data";
                using var ms = new MemoryStream();
                workbook.SaveAs(ms);
                return ms.ToArray();
            }

            // Get all unique columns
            var columns = new List<string>();
            foreach (var row in rows)
            {
                foreach (var key in row.Keys)
                {
                    if (!columns.Contains(key))
                        columns.Add(key);
                }
            }

            // Write header
            for (int c = 0; c < columns.Count; c++)
            {
                var cell = worksheet.Cell(1, c + 1);
                cell.Value = columns[c];
                cell.Style.Font.Bold = true;
                cell.Style.Fill.BackgroundColor = XLColor.LightGray;
            }

            // Write data rows
            for (int r = 0; r < rows.Count; r++)
            {
                for (int c = 0; c < columns.Count; c++)
                {
                    var cell = worksheet.Cell(r + 2, c + 1);
                    if (rows[r].TryGetValue(columns[c], out var val) && val != null)
                    {
                        if (val is DateTime dt)
                            cell.Value = dt.ToString("yyyy-MM-dd HH:mm:ss");
                        else if (val is decimal dec)
                            cell.Value = (double)dec;
                        else if (val is int intVal)
                            cell.Value = intVal;
                        else if (val is long longVal)
                            cell.Value = longVal;
                        else if (val is double dblVal)
                            cell.Value = dblVal;
                        else
                            cell.Value = val.ToString();
                    }
                }
            }

            // Auto-fit columns
            worksheet.Columns().AdjustToContents();

            using var stream = new MemoryStream();
            workbook.SaveAs(stream);
            return stream.ToArray();
        }

        /// <summary>
        /// Send Excel file to AI API at http://10.162.30.178:5000/generate
        /// </summary>
        private async Task<string> SendToAiApiAsync(byte[] excelBytes, string fileName)
        {
            var fileContent = new ByteArrayContent(excelBytes);
            fileContent.Headers.ContentType = new MediaTypeHeaderValue("application/octet-stream");

            var form = new MultipartFormDataContent();
            form.Add(fileContent, "file", fileName);

            var response = await _http.PostAsync($"{_aiBaseUrl}/generate", form);
            response.EnsureSuccessStatusCode();

            return await response.Content.ReadAsStringAsync();
        }
    }
}
