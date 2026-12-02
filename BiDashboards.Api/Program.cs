using BiDashboards.Api.Data;

AppContext.SetSwitch("Switch.Microsoft.Data.SqlClient.UseManagedNetworkingOnWindows", true);

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddSingleton<PbiAffiliateReader>();

var app = builder.Build();

var pathBase = builder.Configuration["PathBase"];
if (string.IsNullOrWhiteSpace(pathBase))
{
    pathBase = Environment.GetEnvironmentVariable("ASPNETCORE_PATHBASE");
}

if (!string.IsNullOrWhiteSpace(pathBase))
{
    app.UsePathBase(pathBase);
}

app.MapGet("/api/affiliates", async (
    string? filter,
    PbiAffiliateReader reader,
    CancellationToken cancellationToken) =>
{
    const string defaultColumn = "affiliateName";
    var column = string.IsNullOrWhiteSpace(filter) ? defaultColumn : filter.Trim();

    if (!column.Equals(defaultColumn, StringComparison.OrdinalIgnoreCase))
    {
        return Results.BadRequest(new
        {
            message = $"Unsupported filter column '{column}'. Supported: {defaultColumn}."
        });
    }

    var names = await reader.GetAffiliateNamesAsync(cancellationToken).ConfigureAwait(false);
    return Results.Ok(names);
})
.WithName("GetAffiliateList");

app.Run();