using MySqlConnector;
using Dapper;
using System.Data;
using System.Text;
using System.Text.RegularExpressions;

namespace ScrewDashboard.Services
{
    public class DatabaseService
    {
        private readonly string _connectionString;
        private static readonly Regex MonthlyTablePattern = new(@"_result_(\d{6})$", RegexOptions.Compiled);

        public DatabaseService(IConfiguration configuration)
        {
            _connectionString = configuration.GetConnectionString("MySQL")
                ?? throw new InvalidOperationException("MySQL connection string not found.");
        }

        private IDbConnection CreateConnection() => new MySqlConnection(_connectionString);

        /// <summary>
        /// Lấy danh sách tất cả bảng có dạng {PN}_{Eqpid}_result_{yyyyMM}
        /// </summary>
        public async Task<List<string>> GetTableNamesAsync()
        {
            using var conn = CreateConnection();
            var tables = (await conn.QueryAsync<string>("SHOW TABLES")).ToList();
            return tables.Where(t => MonthlyTablePattern.IsMatch(t)).ToList();
        }

        /// <summary>
        /// Parse tên bảng thành (PN, Eqpid)
        /// Format: {PN}_{Eqpid}_result_{yyyyMM}
        /// </summary>
        public (string pn, string station) ParseTableName(string tableName)
        {
            if (!MonthlyTablePattern.IsMatch(tableName)) return (tableName, "");

            // Remove "_result_YYYYMM" = 14 chars
            var withoutSuffix = tableName[..^14];
            var lastUnderscore = withoutSuffix.LastIndexOf('_');
            if (lastUnderscore <= 0) return (withoutSuffix, "");

            return (withoutSuffix[..lastUnderscore], withoutSuffix[(lastUnderscore + 1)..]);
        }

        /// <summary>
        /// Lấy danh sách PN và Eqpid từ tên bảng (deduplicated)
        /// </summary>
        public async Task<(List<string> pns, Dictionary<string, List<string>> stationsByPn)> GetFiltersAsync()
        {
            var tables = await GetTableNamesAsync();
            var stationsByPn = new Dictionary<string, List<string>>();

            foreach (var table in tables)
            {
                var (pn, station) = ParseTableName(table);
                if (string.IsNullOrEmpty(station)) continue;

                if (!stationsByPn.ContainsKey(pn))
                    stationsByPn[pn] = new List<string>();

                if (!stationsByPn[pn].Contains(station))
                    stationsByPn[pn].Add(station);
            }

            var pns = stationsByPn.Keys.OrderBy(p => p).ToList();
            foreach (var key in stationsByPn.Keys)
                stationsByPn[key] = stationsByPn[key].OrderBy(s => s).ToList();

            return (pns, stationsByPn);
        }

        /// <summary>
        /// Lấy danh sách tháng (yyyyMM) trong khoảng dateFrom..dateTo
        /// </summary>
        private static List<string> GetMonthsInRange(string? dateFrom, string? dateTo)
        {
            var start = string.IsNullOrEmpty(dateFrom) ? new DateTime(2000, 1, 1) : DateTime.Parse(dateFrom);
            var end   = string.IsNullOrEmpty(dateTo)   ? DateTime.Now              : DateTime.Parse(dateTo);

            var months = new List<string>();
            var current = new DateTime(start.Year, start.Month, 1);
            var last    = new DateTime(end.Year,   end.Month,   1);

            while (current <= last)
            {
                months.Add(current.ToString("yyyyMM"));
                current = current.AddMonths(1);
            }
            return months;
        }

        /// <summary>
        /// Lấy danh sách bảng monthly tồn tại và phù hợp với date range
        /// </summary>
        public async Task<List<string>> GetRelevantTableNamesAsync(
            string pn, string station, string? dateFrom = null, string? dateTo = null)
        {
            var allTables = await GetTableNamesAsync();
            var prefix = $"{pn}_{station}_result_";
            var matching = allTables.Where(t => t.StartsWith(prefix)).ToList();

            if (string.IsNullOrEmpty(dateFrom) && string.IsNullOrEmpty(dateTo))
                return matching.OrderBy(t => t).ToList();

            var months = GetMonthsInRange(dateFrom, dateTo);
            return matching
                .Where(t => months.Contains(t[prefix.Length..]))
                .OrderBy(t => t)
                .ToList();
        }

        /// <summary>
        /// Build WHERE clause cho date range + keyword
        /// </summary>
        private static (string whereClause, DynamicParameters parameters) BuildWhereClause(
            string? dateFrom = null, string? dateTo = null, string? keyword = null)
        {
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
            if (!string.IsNullOrEmpty(keyword))
            {
                conditions.Add("(SN LIKE @Keyword OR Status LIKE @Keyword OR ERROR_CODE LIKE @Keyword)");
                parameters.Add("Keyword", $"%{keyword}%");
            }

            var whereClause = conditions.Count > 0 ? "WHERE " + string.Join(" AND ", conditions) : "";
            return (whereClause, parameters);
        }

        /// <summary>
        /// Build UNION ALL source: single table hoặc subquery gộp nhiều bảng.
        /// Khi nhiều bảng, WHERE được đẩy vào trong từng SELECT để tránh full-scan.
        /// Trả về (fromClause, outerWhere) - outerWhere rỗng khi đã filter bên trong UNION.
        /// </summary>
        private static (string fromClause, string outerWhere) BuildUnionSource(
            List<string> tables, string selectCols, string whereClause)
        {
            if (tables.Count == 1)
                return ($"`{tables[0]}`", whereClause);

            var parts = tables.Select(t => $"SELECT {selectCols} FROM `{t}` {whereClause}");
            return ($"({string.Join(" UNION ALL ", parts)}) AS _combined", "");
        }

        /// <summary>
        /// Query dữ liệu với phân trang + date range + keyword, tự động JOIN các bảng monthly
        /// </summary>
        public async Task<(List<Dictionary<string, object>> rows, int totalCount, List<string> columns)> QueryTableAsync(
            string pn, string station,
            string? dateFrom = null, string? dateTo = null, string? keyword = null,
            int page = 1, int pageSize = 50)
        {
            using var conn = CreateConnection();
            var tables = await GetRelevantTableNamesAsync(pn, station, dateFrom, dateTo);
            if (tables.Count == 0)
                return (new List<Dictionary<string, object>>(), 0, new List<string>());

            var (whereClause, parameters) = BuildWhereClause(dateFrom, dateTo, keyword);
            const string selectCols = "EQPID,SN,Status,ERROR_CODE,Description,Start_Time,End_Time";

            var (fromClause, outerWhere) = BuildUnionSource(tables, selectCols, whereClause);

            var totalCount = await conn.ExecuteScalarAsync<int>(
                $"SELECT COUNT(*) FROM {fromClause} {outerWhere}", parameters);

            // Lấy columns từ bảng đầu tiên (cùng schema)
            var colSql = "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = @Table AND COLUMN_NAME != 'id' AND COLUMN_NAME != 'screw_Count' AND COLUMN_NAME != 'screw_Count_SPEC' ORDER BY ORDINAL_POSITION";
            var columns = (await conn.QueryAsync<string>(colSql, new { Table = tables[0] })).ToList();

            var offset = (page - 1) * pageSize;
            parameters.Add("PageSize", pageSize);
            parameters.Add("Offset", offset);

            var dataSql = $"SELECT {selectCols} FROM {fromClause} {outerWhere} ORDER BY Start_Time LIMIT @PageSize OFFSET @Offset";
            var rows = (await conn.QueryAsync(dataSql, parameters))
                .Select(r => ((IDictionary<string, object>)r).ToDictionary(k => k.Key, k => k.Value))
                .ToList();

            return (rows, totalCount, columns);
        }

        /// <summary>
        /// Export CSV - gộp tất cả bảng monthly trong date range
        /// </summary>
        public async Task<byte[]> ExportCsvAsync(
            string pn, string station,
            string? dateFrom = null, string? dateTo = null, string? keyword = null)
        {
            using var conn = CreateConnection();
            var tables = await GetRelevantTableNamesAsync(pn, station, dateFrom, dateTo);
            if (tables.Count == 0)
                return Encoding.UTF8.GetBytes("No data");

            var (whereClause, parameters) = BuildWhereClause(dateFrom, dateTo, keyword);
            const string selectCols = "EQPID,SN,Status,ERROR_CODE,Description,Start_Time,End_Time";

            var colSql = "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = @Table AND COLUMN_NAME != 'id' AND COLUMN_NAME != 'screw_Count' AND COLUMN_NAME != 'screw_Count_SPEC' ORDER BY ORDINAL_POSITION";
            var columns = (await conn.QueryAsync<string>(colSql, new { Table = tables[0] })).ToList();

            var (fromClause, outerWhere) = BuildUnionSource(tables, selectCols, whereClause);
            var dataSql = $"SELECT {selectCols} FROM {fromClause} {outerWhere} ORDER BY Start_Time";
            var rows = (await conn.QueryAsync(dataSql, parameters)).ToList();

            var sb = new StringBuilder();
            sb.Append('﻿');
            sb.AppendLine(string.Join(",", columns.Select(c => $"\"{c}\"")));
            foreach (var row in rows)
            {
                var dict = (IDictionary<string, object>)row;
                var values = columns.Select(c =>
                {
                    var val = dict.ContainsKey(c) ? dict[c] : null;
                    var str = val?.ToString() ?? "";
                    return $"\"{str.Replace("\"", "\"\"")}\"";
                });
                sb.AppendLine(string.Join(",", values));
            }

            return Encoding.UTF8.GetBytes(sb.ToString());
        }

        /// <summary>
        /// NG rate theo ngày - UNION ALL các bảng monthly
        /// </summary>
        public async Task<List<Dictionary<string, object>>> GetDailyNgRateAsync(
            string pn, string station, string? dateFrom = null, string? dateTo = null)
        {
            using var conn = CreateConnection();
            var tables = await GetRelevantTableNamesAsync(pn, station, dateFrom, dateTo);
            if (tables.Count == 0) return new List<Dictionary<string, object>>();

            var conditions = new List<string> { "Start_Time IS NOT NULL" };
            var parameters = new DynamicParameters();
            if (!string.IsNullOrEmpty(dateFrom)) { conditions.Add("DATE(Start_Time) >= @DateFrom"); parameters.Add("DateFrom", dateFrom); }
            if (!string.IsNullOrEmpty(dateTo))   { conditions.Add("DATE(Start_Time) <= @DateTo");   parameters.Add("DateTo", dateTo); }

            var whereClause = "WHERE " + string.Join(" AND ", conditions);
            var (fromClause, outerWhere) = BuildUnionSource(tables, "Start_Time, Status", whereClause);

            var sql = $@"
                SELECT
                    DATE(Start_Time) AS test_date,
                    COUNT(*) AS total_count,
                    SUM(CASE WHEN Status = 'NG' THEN 1 ELSE 0 END) AS ng_count,
                    SUM(CASE WHEN Status = 'OK' THEN 1 ELSE 0 END) AS ok_count,
                    ROUND(SUM(CASE WHEN Status = 'NG' THEN 1 ELSE 0 END) * 100.0 / COUNT(*), 2) AS ng_rate
                FROM {fromClause}
                {outerWhere}
                GROUP BY DATE(Start_Time)
                ORDER BY test_date";

            return (await conn.QueryAsync(sql, parameters))
                .Select(r => ((IDictionary<string, object>)r).ToDictionary(k => k.Key, k => k.Value))
                .ToList();
        }

        /// <summary>
        /// Top 5 ERROR_CODE NG - UNION ALL các bảng monthly
        /// </summary>
        public async Task<List<Dictionary<string, object>>> GetTopNgErrorCodesAsync(
            string pn, string station,
            string? dateFrom = null, string? dateTo = null, string? date = null)
        {
            using var conn = CreateConnection();
            var tables = await GetRelevantTableNamesAsync(pn, station, dateFrom, dateTo);
            if (tables.Count == 0) return new List<Dictionary<string, object>>();

            var conditions = new List<string> { "Status = 'NG'" };
            var parameters = new DynamicParameters();
            if (!string.IsNullOrEmpty(date))     { conditions.Add("DATE(Start_Time) = @Date");       parameters.Add("Date", date); }
            if (!string.IsNullOrEmpty(dateFrom)) { conditions.Add("DATE(Start_Time) >= @DateFrom");  parameters.Add("DateFrom", dateFrom); }
            if (!string.IsNullOrEmpty(dateTo))   { conditions.Add("DATE(Start_Time) <= @DateTo");    parameters.Add("DateTo", dateTo); }

            var whereClause = "WHERE " + string.Join(" AND ", conditions);
            var (fromClause, outerWhere) = BuildUnionSource(
                tables, "ERROR_CODE, Start_Time, End_Time", whereClause);

            var sql = $@"
                SELECT
                    ERROR_CODE,
                    COUNT(*) AS ng_count,
                    ROUND(AVG(TIMESTAMPDIFF(SECOND, Start_Time, End_Time)), 2) AS avg_test_duration_sec,
                    ROUND(MIN(TIMESTAMPDIFF(SECOND, Start_Time, End_Time)), 2) AS min_test_duration_sec,
                    ROUND(MAX(TIMESTAMPDIFF(SECOND, Start_Time, End_Time)), 2) AS max_test_duration_sec
                FROM {fromClause}
                {outerWhere}
                GROUP BY ERROR_CODE
                ORDER BY ng_count DESC
                LIMIT 5";

            return (await conn.QueryAsync(sql, parameters))
                .Select(r => ((IDictionary<string, object>)r).ToDictionary(k => k.Key, k => k.Value))
                .ToList();
        }

        /// <summary>
        /// Thống kê tổng quan - UNION ALL các bảng monthly
        /// </summary>
        public async Task<Dictionary<string, object>> GetSummaryStatsAsync1(
            string pn, string station,
            string? dateFrom = null, string? dateTo = null, string? keyword = null)
        {
            using var conn = CreateConnection();
            var tables = await GetRelevantTableNamesAsync(pn, station, dateFrom, dateTo);
            if (tables.Count == 0) return new Dictionary<string, object>();

            var conditions = new List<string> { "Start_Time IS NOT NULL" };
            var parameters = new DynamicParameters();
            if (!string.IsNullOrEmpty(dateFrom)) { conditions.Add("DATE(Start_Time) >= @DateFrom"); parameters.Add("DateFrom", dateFrom); }
            if (!string.IsNullOrEmpty(dateTo))   { conditions.Add("DATE(Start_Time) <= @DateTo");   parameters.Add("DateTo", dateTo); }
            if (!string.IsNullOrEmpty(keyword))
            {
                conditions.Add("(SN LIKE @Keyword OR Status LIKE @Keyword OR ERROR_CODE LIKE @Keyword)");
                parameters.Add("Keyword", $"%{keyword}%");
            }

            var whereClause = "WHERE " + string.Join(" AND ", conditions);
            var (fromClause, outerWhere) = BuildUnionSource(
                tables, "Status, Start_Time, End_Time, SN, ERROR_CODE", whereClause);

            var sql = $@"
                SELECT
                    COUNT(*) AS total_count,
                    SUM(CASE WHEN Status = 'OK' THEN 1 ELSE 0 END) AS ok_count,
                    SUM(CASE WHEN Status = 'NG' THEN 1 ELSE 0 END) AS ng_count,
                    ROUND(SUM(CASE WHEN Status = 'NG' THEN 1 ELSE 0 END) * 100.0 / NULLIF(COUNT(*), 0), 2) AS ng_rate,
                    ROUND(AVG(TIMESTAMPDIFF(SECOND, Start_Time, End_Time)), 2) AS avg_test_duration_sec,
                    MIN(Start_Time) AS first_test,
                    MAX(End_Time) AS last_test
                FROM {fromClause}
                {outerWhere}";

            var row = await conn.QueryFirstOrDefaultAsync(sql, parameters);
            if (row == null) return new Dictionary<string, object>();

            return ((IDictionary<string, object>)row).ToDictionary(k => k.Key, k => k.Value);
        }
        /// <summary>
        /// NG trend theo giờ trong ngày - UNION ALL các bảng monthly
        /// </summary>
        public async Task<List<Dictionary<string, object>>> GetNgTrendByHourAsync(
            string pn, string station,
            string? dateFrom = null, string? dateTo = null, string? date = null)
        {
            using var conn = CreateConnection();
            var tables = await GetRelevantTableNamesAsync(pn, station, dateFrom, dateTo);
            if (tables.Count == 0) return new List<Dictionary<string, object>>();

            var conditions = new List<string> { "Start_Time IS NOT NULL" };
            var parameters = new DynamicParameters();
            if (!string.IsNullOrEmpty(date))     { conditions.Add("DATE(Start_Time) = @Date");      parameters.Add("Date", date); }
            if (!string.IsNullOrEmpty(dateFrom)) { conditions.Add("DATE(Start_Time) >= @DateFrom"); parameters.Add("DateFrom", dateFrom); }
            if (!string.IsNullOrEmpty(dateTo))   { conditions.Add("DATE(Start_Time) <= @DateTo");   parameters.Add("DateTo", dateTo); }

            var whereClause = "WHERE " + string.Join(" AND ", conditions);
            var (fromClause, outerWhere) = BuildUnionSource(tables, "Start_Time, Status", whereClause);

            var sql = $@"
                SELECT
                    HOUR(Start_Time) AS test_hour,
                    COUNT(*) AS total_count,
                    SUM(CASE WHEN Status = 'NG' THEN 1 ELSE 0 END) AS ng_count,
                    ROUND(SUM(CASE WHEN Status = 'NG' THEN 1 ELSE 0 END) * 100.0 / COUNT(*), 2) AS ng_rate
                FROM {fromClause}
                {outerWhere}
                GROUP BY HOUR(Start_Time)
                ORDER BY test_hour";

            return (await conn.QueryAsync(sql, parameters))
                .Select(r => ((IDictionary<string, object>)r).ToDictionary(k => k.Key, k => k.Value))
                .ToList();
        }

        /// <summary>
        /// Lấy chi tiết screw data từ bảng {pn}_{station}_data theo SN và Start_Time
        /// </summary>
        public async Task<(List<Dictionary<string, object>> rows, List<string> columns)> GetSnDetailAsync(
            string pn, string station, string sn, string startTime)
        {
            var dataTable = $"{pn}_{station}_data";
            using var conn = CreateConnection();

            var allTables = (await conn.QueryAsync<string>("SHOW TABLES")).ToList();
            if (!allTables.Contains(dataTable))
                return (new List<Dictionary<string, object>>(), new List<string>());

            var colSql = "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = @Table AND COLUMN_NAME != 'id' ORDER BY ORDINAL_POSITION";
            var columns = (await conn.QueryAsync<string>(colSql, new { Table = dataTable })).ToList();

            var parameters = new DynamicParameters();
            parameters.Add("SN", sn);
            parameters.Add("StartTime", startTime);

            var sql = $"SELECT * FROM `{dataTable}` WHERE SN = @SN AND DUT_Start_Time = @StartTime ORDER BY id";
            var rows = (await conn.QueryAsync(sql, parameters))
                .Select(r => ((IDictionary<string, object>)r).ToDictionary(k => k.Key, k => k.Value))
                .ToList();

            return (rows, columns);
        }
    }
}
