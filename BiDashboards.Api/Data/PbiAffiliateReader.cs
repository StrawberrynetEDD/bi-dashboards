using System.Data;
using Microsoft.Data.SqlClient;

namespace BiDashboards.Api.Data;

/// <summary>Read-only access to PBI affiliate dimension. Only whitelisted SELECT statements are executed.</summary>
public sealed class PbiAffiliateReader(IConfiguration configuration, ILogger<PbiAffiliateReader> logger)
{
    private const string AffiliateNamesSql = """
        SELECT [AffiliateName]
          FROM [PBI_Retail_Performance].[dbo].[vPBI_DIM_Affiliate]
          ORDER BY [AffiliateName] ASC
        """;

    public async Task<IReadOnlyList<string>> GetAffiliateNamesAsync(CancellationToken cancellationToken)
    {
        var connectionString = configuration.GetConnectionString("PbiReport")
            ?? throw new InvalidOperationException("Connection string 'PbiReport' is not configured.");

        var builder = new SqlConnectionStringBuilder(connectionString);
        if (!builder.Encrypt)
        {
            builder.Encrypt = true;
        }

        await using var connection = new SqlConnection(builder.ConnectionString);
        await connection.OpenAsync(cancellationToken).ConfigureAwait(false);

        await using var command = connection.CreateCommand();
        command.CommandText = AffiliateNamesSql;
        command.CommandType = CommandType.Text;
        command.CommandTimeout = 120;

        var results = new List<string>();
        await using var reader = await command.ExecuteReaderAsync(cancellationToken).ConfigureAwait(false);
        while (await reader.ReadAsync(cancellationToken).ConfigureAwait(false))
        {
            var ordinal = reader.GetOrdinal("AffiliateName");
            if (!reader.IsDBNull(ordinal))
            {
                var name = reader.GetValue(ordinal)?.ToString();
                if (!string.IsNullOrEmpty(name))
                {
                    results.Add(name);
                }
            }
        }

        logger.LogInformation("GetAffiliateList returned {Count} name(s)", results.Count);
        return results;
    }
}