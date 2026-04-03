# 🔧 Screw Dashboard V8 — Dark Mode + New Features

## 🆕 What's New in V8

### 🌙 Dark Mode (Enhanced)
- GitHub-inspired dark theme (default)
- Smooth transitions between Light/Dark
- All components fully themed: tables, charts, modals, Select2, Flatpickr, scrollbars

### 📜 AI Report History
- Auto-save every AI analysis to `localStorage`
- View, search, filter, delete history records
- Export history as JSON
- Max 100 records with "time ago" display

### ⚖️ Compare Reports
- Side-by-side comparison of any 2 AI reports
- Select from history dropdown
- Markdown rendered in both panels

### 📈 Quick Stats (NEW)
- One-click overview of all key metrics
- Top error code, peak hour, worst/best day
- Average test duration, active days count

### 🔀 Multi-Station Comparison (NEW)
- Compare ALL stations for the selected PN
- Table view: Total, OK, NG, NG Rate, Duration, Status
- Color-coded status badges (Good/Medium/High)
- Overall summary across all stations

### 🔔 Toast Notifications
- Non-intrusive notifications for actions
- Success, error, warning, info types

### 📋 Copy Report
- One-click copy AI report to clipboard

## 📁 Project Structure

```
ScrewDashboard/
├── Program.cs
├── ScrewDashboard.csproj
├── appsettings.json
├── Controllers/
│   ├── HomeController.cs
│   └── ApiController.cs
├── Services/
│   ├── DatabaseService.cs
│   └── AiAnalysisService.cs
├── Views/
│   ├── Home/Index.cshtml
│   └── Shared/_Layout.cshtml
└── wwwroot/
    ├── css/site.css
    └── js/app.js
```

## 🚀 How to Run

```bash
cd ScrewDashboard
dotnet restore
dotnet run
```

Open: **http://localhost:5000**

## ⚙️ Configuration

- **MySQL**: `10.169.100.78` / `screw_dashboard` / user: `se`
- **AI API**: `http://10.162.30.178:5000`
- **Table format**: `{PN}_{Station}_result`
