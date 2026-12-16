import { describe, expect, it } from 'vitest';
import type { ComplianceSource } from './ComplianceSource';
import { DsePasteSource } from './dsePasteParser';

describe('DsePasteSource', () => {
  const parser: ComplianceSource = new DsePasteSource();

  it('parses the SPEC sample structure and flags missing-email rows as warnings', () => {
    const input = [
      'Name\tGrade\tRoles\tEmail\tPhone\tStatus',
      'JANE DOE\tJunior\tPresident D SO\tJane.Doe@UNC.EDU\t919-555-0101\tApproved-Active',
      'FIRST LAST\tGRADE\t\tGRADE PHONE\tDisapproved',
    ].join('\n');

    const result = parser.parse(input);

    expect(result.records).toEqual([
      {
        unc_email: 'jane.doe@unc.edu',
        name: 'JANE DOE',
        dse_status: 'Approved-Active',
      },
    ]);
    expect(Object.keys(result.records[0]).sort()).toEqual([
      'dse_status',
      'name',
      'unc_email',
    ]);
    expect(result.duplicates).toBe(0);
    expect(result.warnings).toEqual([
      {
        lineNumber: 3,
        rawLine: 'FIRST LAST\tGRADE\t\tGRADE PHONE\tDisapproved',
        reason: 'Missing valid email',
      },
    ]);
  });

  it('handles shifted columns, UNC subdomain email normalization, CRLF, and blank lines', () => {
    const input = [
      '',
      '  ',
      'Alex Tarheel\tSenior\talex@ad.unc.edu\tPending',
      'Sam Heel\t\t\t919-555-0199\tsam.heel@live.unc.edu\tDisapproved',
      'Morgan Blue\tFreshman\tMorgan.Blue@Email.UNC.edu\tApproved-Active',
      'Chris Ram\tSophomore\tSO\t  CHRIS@UNC.EDU  \tApproved-Active',
      '',
    ].join('\r\n');

    const result = parser.parse(input);

    expect(result.warnings).toEqual([]);
    expect(result.duplicates).toBe(0);
    expect(result.records).toEqual([
      {
        unc_email: 'alex@unc.edu',
        name: 'Alex Tarheel',
        dse_status: 'Pending',
      },
      {
        unc_email: 'sam.heel@unc.edu',
        name: 'Sam Heel',
        dse_status: 'Disapproved',
      },
      {
        unc_email: 'morgan.blue@unc.edu',
        name: 'Morgan Blue',
        dse_status: 'Approved-Active',
      },
      {
        unc_email: 'chris@unc.edu',
        name: 'Chris Ram',
        dse_status: 'Approved-Active',
      },
    ]);
  });

  it('records warnings with line numbers for missing email, missing status, or missing name', () => {
    const input = [
      'Name\tEmail\tStatus',
      'No Email Member\tSenior\tPending',
      'No Status Member\tnostatus@unc.edu\t919-555-0123',
      'Missing Both\tJunior\tSO',
      '\tnoname@unc.edu\tApproved-Active',
    ].join('\n');

    const result = parser.parse(input);

    expect(result.records).toEqual([]);
    expect(result.warnings).toHaveLength(4);
    expect(result.warnings[0]).toMatchObject({
      lineNumber: 2,
      reason: 'Missing valid email',
    });
    expect(result.warnings[1]).toMatchObject({
      lineNumber: 3,
      reason: 'Missing DSE status',
    });
    expect(result.warnings[2]).toMatchObject({
      lineNumber: 4,
      reason: 'Missing valid email and DSE status',
    });
    expect(result.warnings[3]).toMatchObject({
      lineNumber: 5,
      reason: 'Missing member name in column 0',
    });
  });

  it('deduplicates repeated unc_email rows across case and @email/@ad/@live aliases', () => {
    const input = [
      'Taylor Swift\tSenior\ttaylor@email.unc.edu\tApproved-Active',
      'Taylor Swift\tSenior\tTAYLOR@ad.unc.edu\tApproved-Active',
      'Taylor Swift\tSenior\t taylor@unc.edu \tPending',
      'Jordan Lee\tJunior\tjordan@live.unc.edu\tPending',
    ].join('\n');

    const result = parser.parse(input);

    expect(result.records).toEqual([
      {
        unc_email: 'taylor@unc.edu',
        name: 'Taylor Swift',
        dse_status: 'Approved-Active',
      },
      {
        unc_email: 'jordan@unc.edu',
        name: 'Jordan Lee',
        dse_status: 'Pending',
      },
    ]);
    expect(result.duplicates).toBe(2);
    expect(result.warnings).toEqual([]);
  });

  it('normalizes known status casing and ignores literal censored EMAIL token', () => {
    const input = [
      'FIRST LAST\tGRADE\tPresident D SO\tEMAIL\tPHONE\tApproved-Active',
      'Pat Heel\tJunior\tpat@unc.edu\tapproved-active',
    ].join('\n');

    const result = parser.parse(input);

    expect(result.records).toEqual([
      {
        unc_email: 'pat@unc.edu',
        name: 'Pat Heel',
        dse_status: 'Approved-Active',
      },
    ]);
    expect(result.warnings).toEqual([
      {
        lineNumber: 1,
        rawLine: 'FIRST LAST\tGRADE\tPresident D SO\tEMAIL\tPHONE\tApproved-Active',
        reason: 'Missing valid email',
      },
    ]);
  });
});
