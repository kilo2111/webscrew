using MySqlConnector;
using Dapper;
using System.Data;
using System.Text;

namespace ScrewDashboard.Services
{
    public class DatabaseService
    {
        private readonly string _connectionString;

        public DatabaseService(IConfiguration configuration)
        {
            _connectionString = configuration.GetConnectionString("MySQL")
                ?? throw new InvalidOperationException("MySQL connection string not found.");
        }

        private IDbConnection CreateConnection() => new MySqlConnection(_connectionString);

        /// <summary>
        /// Lấy danh sách tất cả bảng có dạng {PN}_{Station}_result
        /// </summary>
        public async Task<List<string>> GetTableNamesAsync()
        {
            using var conn = CreateConnection();
            var tables = (await conn.QueryAsync<string>("SHOW TABLES")).ToList();
            return tables.Where(t => t.EndsWith("_result")).ToList();
        }

        /// <summary>
        /// Parse tên bảng thành (PN, Station)
        /// Format: {PN}_{Station}_result
        /// </summary>
        public (string pn, string station) ParseTableName(string tableName)
        {
            var withoutSuffix = tableName[..^7]; // remove "_result"
            var lastUnderscore = withoutSuffix.LastIndexOf('_');
            if (lastUnderscore <= 0)
                return (withoutSuffix, "");

            var pn = withoutSuffix[..lastUnderscore];
            var station = withoutSuffix[(lastUnderscore + 1)..];
            return (pn, station);
        }

        /// <summary>
        /// Lấy danh sách PN và Station từ tên bảng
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
        /// Build WHERE clause cho Start_Time date range + keyword search
        /// </summary>
        private (string whereClause, DynamicParameters parameters) BuildWhereClause(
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
                conditions.Add("(SN LIKE @Keyword OR Fasteningstatus LIKE @Keyword OR ERROR_CODE LIKE @Keyword)");
                parameters.Add("Keyword", $"%{keyword}%");
            }

            var whereClause = conditions.Count > 0
                ? "WHERE " + string.Join(" AND ", conditions)
                : "";

            return (whereClause, parameters);
        }
      
        /// <summary>
        /// Query dữ liệu từ bảng với phân trang + date range + keyword
        /// </summary>
        public async Task<(List<Dictionary<string, object>> rows, int totalCount, List<string> columns)> QueryTableAsync(
            string pn, string station,
            string? dateFrom = null, string? dateTo = null, string? keyword = null,
            int page = 1, int pageSize = 50)
        {
            var tableName = $"{pn}_{station}_result";
            using var conn = CreateConnection();

            // Validate table exists
            var tables = await GetTableNamesAsync();
            if (!tables.Contains(tableName))
                return (new List<Dictionary<string, object>>(), 0, new List<string>());

            var (whereClause, parameters) = BuildWhereClause(dateFrom, dateTo, keyword);

            // Get total count
            var countSql = $"SELECT COUNT(*) FROM `{tableName}` {whereClause}";
            var totalCount = await conn.ExecuteScalarAsync<int>(countSql, parameters);

            // Get columns
            var colSql = $"SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = @Table AND COLUMN_NAME != 'id' AND COLUMN_NAME != 'screw_Count' AND COLUMN_NAME != 'screw_Count_SPEC' ORDER BY ORDINAL_POSITION";
            var columns = (await conn.QueryAsync<string>(colSql, new { Table = tableName })).ToList();

            // Get data with pagination
            var offset = (page - 1) * pageSize;
            parameters.Add("PageSize", pageSize);
            parameters.Add("Offset", offset);
          //  var dataSql = $"SELECT * FROM `{tableName}` {whereClause} ORDER BY id LIMIT @PageSize OFFSET @Offset";
            var dataSql = $"SELECT EQPID,SN,Fasteningstatus,ERROR_CODE,Start_Time,End_Time FROM `{tableName}` {whereClause} ORDER BY id LIMIT @PageSize OFFSET @Offset";
            var rows = (await conn.QueryAsync(dataSql, parameters))
                .Select(r => ((IDictionary<string, object>)r).ToDictionary(k => k.Key, k => k.Value))
                .ToList();

            return (rows, totalCount, columns);
        }

        /// <summary>
        /// Export CSV - lấy toàn bộ dữ liệu theo filter
        /// </summary>
        public async Task<byte[]> ExportCsvAsync(
            string pn, string station,
            string? dateFrom = null, string? dateTo = null, string? keyword = null)
        {
            var tableName = $"{pn}_{station}_result";
            using var conn = CreateConnection();

            var tables = await GetTableNamesAsync();
            if (!tables.Contains(tableName))
                return Encoding.UTF8.GetBytes("No data");

            var (whereClause, parameters) = BuildWhereClause(dateFrom, dateTo, keyword);

            // Get columns
            var colSql = $"SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = @Table AND COLUMN_NAME != 'id' AND COLUMN_NAME != 'screw_Count' AND COLUMN_NAME != 'screw_Count_SPEC' ORDER BY ORDINAL_POSITION";
            var columns = (await conn.QueryAsync<string>(colSql, new { Table = tableName })).ToList();

            // Get all data
            var dataSql = $"SELECT EQPID,SN,Fasteningstatus,ERROR_CODE,Start_Time,End_Time FROM `{tableName}` {whereClause} ORDER BY id";
            var rows = (await conn.QueryAsync(dataSql, parameters)).ToList();

            var sb = new StringBuilder();
            // BOM for Excel UTF-8
            sb.Append('\uFEFF');
            // Header
            sb.AppendLine(string.Join(",", columns.Select(c => $"\"{c}\"")));
            // Rows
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
        /// Lấy dữ liệu NG rate theo ngày (Fasteningstatus) - filter by date range
        /// </summary>
        public async Task<List<Dictionary<string, object>>> GetDailyNgRateAsync(
            string pn, string station, string? dateFrom = null, string? dateTo = null)
        {
            var tableName = $"{pn}_{station}_result";
            using var conn = CreateConnection();

            var tables = await GetTableNamesAsync();
            if (!tables.Contains(tableName))
                return new List<Dictionary<string, object>>();

            var conditions = new List<string> { "Start_Time IS NOT NULL" };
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

            var whereClause = "WHERE " + string.Join(" AND ", conditions);

            var sql = $@"
                SELECT 
                    DATE(Start_Time) AS test_date,
                    COUNT(*) AS total_count,
                    SUM(CASE WHEN Fasteningstatus = 'NG' THEN 1 ELSE 0 END) AS ng_count,
                    SUM(CASE WHEN Fasteningstatus = 'OK' THEN 1 ELSE 0 END) AS ok_count,
                    ROUND(SUM(CASE WHEN Fasteningstatus = 'NG' THEN 1 ELSE 0 END) * 100.0 / COUNT(*), 2) AS ng_rate
                FROM `{tableName}`
                {whereClause}
                GROUP BY DATE(Start_Time)
                ORDER BY test_date";

            var rows = (await conn.QueryAsync(sql, parameters))
                .Select(r => ((IDictionary<string, object>)r).ToDictionary(k => k.Key, k => k.Value))
                .ToList();

            return rows;
        }

        /// <summary>
        /// Lấy Top 5 ERROR_CODE NG - filter by date range
        /// </summary>
        public async Task<List<Dictionary<string, object>>> GetTopNgErrorCodesAsync(
            string pn, string station,
            string? dateFrom = null, string? dateTo = null, string? date = null)
        {
            var tableName = $"{pn}_{station}_result";
            using var conn = CreateConnection();

            var tables = await GetTableNamesAsync();
            if (!tables.Contains(tableName))
                return new List<Dictionary<string, object>>();

            var conditions = new List<string> { "Fasteningstatus = 'NG'" };
            var parameters = new DynamicParameters();

            if (!string.IsNullOrEmpty(date))
            {
                conditions.Add("DATE(Start_Time) = @Date");
                parameters.Add("Date", date);
            }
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

            var whereClause = "WHERE " + string.Join(" AND ", conditions);

            var sql = $@"
                SELECT 
                    ERROR_CODE,
                    COUNT(*) AS ng_count,
                    ROUND(AVG(TIMESTAMPDIFF(SECOND, Start_Time, End_Time)), 2) AS avg_test_duration_sec,
                    ROUND(MIN(TIMESTAMPDIFF(SECOND, Start_Time, End_Time)), 2) AS min_test_duration_sec,
                    ROUND(MAX(TIMESTAMPDIFF(SECOND, Start_Time, End_Time)), 2) AS max_test_duration_sec
                FROM `{tableName}`
                {whereClause}
                GROUP BY ERROR_CODE
                ORDER BY ng_count DESC
                LIMIT 5";

            var rows = (await conn.QueryAsync(sql, parameters))
                .Select(r => ((IDictionary<string, object>)r).ToDictionary(k => k.Key, k => k.Value))
                .ToList();

            return rows;
        }

        /// <summary>
        /// Lấy thống kê tổng quan - filter by date range + keyword
        /// </summary>
        public async Task<Dictionary<string, object>> GetSummaryStatsAsync(
            string pn, string station,
            string? dateFrom = null, string? dateTo = null, string? keyword = null)
        {
            var tableName = $"{pn}_{station}_result";
            using var conn = CreateConnection();

            var tables = await GetTableNamesAsync();
            if (!tables.Contains(tableName))
                return new Dictionary<string, object>();

            var conditions = new List<string> { "Start_Time IS NOT NULL", "End_Time IS NOT NULL" };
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
                conditions.Add("(SN LIKE @Keyword OR Fasteningstatus LIKE @Keyword OR ERROR_CODE LIKE @Keyword)");
                parameters.Add("Keyword", $"%{keyword}%");
            }

            var whereClause = "WHERE " + string.Join(" AND ", conditions);

            var sql = $@"
                SELECT 
                    COUNT(*) AS total_count,
                    SUM(CASE WHEN Fasteningstatus = 'OK' THEN 1 ELSE 0 END) AS ok_count,
                    SUM(CASE WHEN Fasteningstatus = 'NG' THEN 1 ELSE 0 END) AS ng_count,
                    ROUND(SUM(CASE WHEN Fasteningstatus = 'NG' THEN 1 ELSE 0 END) * 100.0 / NULLIF(COUNT(*), 0), 2) AS ng_rate,
                    ROUND(AVG(TIMESTAMPDIFF(SECOND, Start_Time, End_Time)), 2) AS avg_test_duration_sec,
                    MIN(Start_Time) AS first_test,
                    MAX(End_Time) AS last_test
                FROM `{tableName}`
                {whereClause}";

            var row = await conn.QueryFirstOrDefaultAsync(sql, parameters);
            if (row == null) return new Dictionary<string, object>();

            return ((IDictionary<string, object>)row).ToDictionary(k => k.Key, k => k.Value);
        }

        /// <summary>
        /// Lấy chi tiết screw data từ bảng {pn}_{station}_data theo SN và Start_Time
        /// </summary>
        public async Task<(List<Dictionary<string, object>> rows, List<string> columns)> GetSnDetailAsync(
            string pn, string station, string sn, string startTime)
        {
            var dataTable = $"{pn}_{station}_data";
            using var conn = CreateConnection();

            // Validate table exists
            var allTables = (await conn.QueryAsync<string>("SHOW TABLES")).ToList();
            if (!allTables.Contains(dataTable))
                return (new List<Dictionary<string, object>>(), new List<string>());

            // Get columns (exclude id if present)
            var colSql = $"SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = @Table AND COLUMN_NAME != 'id' ORDER BY ORDINAL_POSITION";
         //   Console.WriteLine(colSql);
            var columns = (await conn.QueryAsync<string>(colSql, new { Table = dataTable })).ToList();

            var parameters = new DynamicParameters();
            parameters.Add("SN", sn);
            parameters.Add("StartTime", startTime);

            var sql = $"SELECT * FROM `{dataTable}` WHERE SN = @SN AND Start_Time = @StartTime ORDER BY id";
           // Console.WriteLine(sql);
            var rows = (await conn.QueryAsync(sql, parameters))
                .Select(r => ((IDictionary<string, object>)r).ToDictionary(k => k.Key, k => k.Value))
                .ToList();

            return (rows, columns);
        }

        /// <summary>
        /// Lấy NG trend theo giờ trong ngày - filter by date range
        /// </summary>
        public async Task<List<Dictionary<string, object>>> GetNgTrendByHourAsync(
            string pn, string station,
            string? dateFrom = null, string? dateTo = null, string? date = null)
        {
            var tableName = $"{pn}_{station}_result";
            using var conn = CreateConnection();

            var tables = await GetTableNamesAsync();
            if (!tables.Contains(tableName))
                return new List<Dictionary<string, object>>();

            var conditions = new List<string> { "Start_Time IS NOT NULL" };
            var parameters = new DynamicParameters();

            if (!string.IsNullOrEmpty(date))
            {
                conditions.Add("DATE(Start_Time) = @Date");
                parameters.Add("Date", date);
            }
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

            var whereClause = "WHERE " + string.Join(" AND ", conditions);

            var sql = $@"
                SELECT 
                    HOUR(Start_Time) AS test_hour,
                    COUNT(*) AS total_count,
                    SUM(CASE WHEN Fasteningstatus = 'NG' THEN 1 ELSE 0 END) AS ng_count,
                    ROUND(SUM(CASE WHEN Fasteningstatus = 'NG' THEN 1 ELSE 0 END) * 100.0 / COUNT(*), 2) AS ng_rate
                FROM `{tableName}`
                {whereClause}
                GROUP BY HOUR(Start_Time)
                ORDER BY test_hour";

            var rows = (await conn.QueryAsync(sql, parameters))
                .Select(r => ((IDictionary<string, object>)r).ToDictionary(k => k.Key, k => k.Value))
                .ToList();

            return rows;
        }
    }
}
