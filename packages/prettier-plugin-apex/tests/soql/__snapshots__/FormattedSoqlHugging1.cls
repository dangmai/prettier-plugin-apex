public class SoqlHugging {
  void assignments() {
    // apex-specific (declaration RHS, query fits)
    List<Account> accounts = [SELECT Id FROM Account WHERE Id = :accountId];
    // apex-specific (declaration RHS, query breaks)
    List<Account> accounts = [
      SELECT Id, Name, Industry, AnnualRevenue
      FROM Account
      WHERE Name = 'Super Long Name That Will Break'
    ];
    // apex-specific (assignment RHS, query fits)
    accounts = [SELECT Id, Name FROM Account WHERE Id = :accountId LIMIT 1];
    // apex-specific (assignment RHS, query breaks)
    accounts = [
      SELECT Id, Name, Industry, AnnualRevenue
      FROM Account
      WHERE Name = 'Super Long Name That Will Break'
    ];
    // apex-specific (declaration RHS, query fits on next line only)
    List<Opportunity> openOpportunitiesForAccount = [
      SELECT Id
      FROM Opportunity
      WHERE IsClosed = FALSE
    ];
  }

  void binaryOperands() {
    // issue #573
    Boolean hasFoo =
      [
        SELECT Id
        FROM Something__c
        WHERE Account__c = :accountId AND Name LIKE '%_FOO'
      ]
      .size() > 0;
    // apex-specific (query fits, > 0)
    Boolean hasFoo = [SELECT Id FROM Something__c].size() > 0;
    // apex-specific (query fits, whole RHS fits on next line)
    Boolean hasAnyAccountsForTheCurrentUser =
      [SELECT Id FROM Account WHERE OwnerId = :userId].size() > 0;
    // apex-specific (query breaks, && other operand)
    Boolean isValid =
      [
        SELECT Id
        FROM Something__c
        WHERE Account__c = :accountId AND Name LIKE '%_FOO'
      ]
      .isEmpty() && otherCondition;
    // apex-specific (query fits, && other operand breaks)
    Boolean isValid =
      [SELECT Id FROM Something__c]
      .isEmpty() &&
      someOtherVeryLongConditionName &&
      yetAnotherCondition;
    // apex-specific (query as right operand)
    Boolean isValid =
      expectedRecordCount ==
      [
        SELECT COUNT()
        FROM Something__c
        WHERE Account__c = :accountId AND IsActive__c = TRUE
      ];
  }

  void chains() {
    // apex-specific (.size(), query breaks)
    Integer total = [
        SELECT Id
        FROM Contact
        WHERE Name = 'Super Long Name That Will Break On Its Own'
      ]
      .size();
    // apex-specific ([0].Id, query breaks)
    Id contactId = [
      SELECT Id
      FROM Contact
      WHERE Name = 'Super Long Name That Will Break On Its Own'
    ][0]
    .Id;
    // apex-specific ([0].Id, query fits)
    Id contactId = [SELECT Id FROM Contact LIMIT 1][0].Id;
    // apex-specific (.get(0).Name, query breaks)
    String contactName = [
        SELECT Id, Name
        FROM Contact
        WHERE Name = 'Super Long Name That Will Break'
      ]
      .get(0)
      .Name;
    // apex-specific (3+ calls after the query, query fits)
    String result = [SELECT Id FROM Contact]
      .toString()
      .trim()
      .toLowerCase()
      .substring(0, 10);
    // apex-specific (3+ calls after the query, query breaks)
    String result = [
        SELECT Id
        FROM Contact
        WHERE Name = 'Super Long Name That Will Break On Its Own'
      ]
      .toString()
      .trim()
      .toLowerCase();
    // apex-specific (3+ calls with non-simple arguments)
    String result = [SELECT Id FROM Contact LIMIT 1]
      .toString()
      .substring(offset + 1)
      .replace(oldValue + 'x', newValue)
      .trim();
  }

  void ternaries() {
    // apex-specific (ternary condition headed by SOQL, query fits)
    String label = [SELECT Id FROM Contact].isEmpty() ? 'none' : 'some';
    // apex-specific (ternary condition headed by SOQL, query breaks)
    String label = [
          SELECT Id
          FROM Contact
          WHERE Name = 'Super Long Name That Will Break On Its Own'
        ]
        .isEmpty()
      ? 'none'
      : 'some';
  }

  void switches() {
    // apex-specific (switch on SOQL, query fits)
    switch on [SELECT Id, Name FROM Contact LIMIT 1].size() {
      when 0 {
        System.debug('none');
      }
      when else {
        System.debug('some');
      }
    }
    // apex-specific (switch on SOQL, query breaks)
    switch on
      [
          SELECT Id, Name
          FROM Contact
          WHERE Name = 'Super Long Name That Will Break The Line'
          LIMIT 1
        ]
        .size() {
      when 0 {
        System.debug('none');
      }
      when else {
        System.debug('some');
      }
    }
  }

  void arguments() {
    // issue #1951
    User[] users = Query.of([SELECT LastName FROM User LIMIT 1]).getList();
    // issue #1951 (query breaks)
    User[] users = Query.of(
        [
          SELECT LastName, FirstName, Email
          FROM User
          WHERE IsActive = TRUE
          LIMIT 1
        ]
      )
      .getList();
    // issue #1951
    updateAccounts([SELECT Id FROM Account]);
    // issue #1951 (query breaks)
    updateAccounts(
      [
        SELECT Id, Name, Industry
        FROM Account
        WHERE Name = 'Super Long Name That Will Break'
      ]
    );
    // apex-specific (SOQL as last argument, query breaks)
    updateAccounts(
      accountsToUpdate,
      [
        SELECT Id, Name
        FROM Account
        WHERE Name = 'Super Long Name That Will Break'
      ]
    );
    // apex-specific (SOQL as first of two arguments, query breaks)
    updateAccounts(
      [
        SELECT Id, Name
        FROM Account
        WHERE Name = 'Super Long Name That Will Break'
      ],
      accountsToUpdate
    );
    // apex-specific (SOQL as only argument with a chain after the call)
    System.debug(
      [
          SELECT Id
          FROM Contact
          WHERE Name = 'Super Long Name That Will Break On Its Own'
        ]
        .size()
    );
    // apex-specific (SOQL as only argument of new)
    Set<Id> ids = new Map<Id, Account>(
        [SELECT Id FROM Account WHERE Name = 'Super Long Name That Will Break']
      )
      .keySet();
  }

  void loops() {
    // apex-specific (for-loop iterable, query fits)
    for (Account a : [SELECT Id FROM Account]) {
      System.debug(a);
    }
    // apex-specific (for-loop iterable, query breaks)
    for (Account a : [
      SELECT Id, Name, Industry
      FROM Account
      WHERE Name = 'Super Long Name That Will Break'
    ]) {
      System.debug(a);
    }
    // apex-specific (for-loop iterable with property chain)
    for (
      Contact c : [
        SELECT Id, (SELECT Id FROM Contacts)
        FROM Account
        WHERE Name = 'Super Long Name'
        LIMIT 1
      ]
      .Contacts
    ) {
      System.debug(c);
    }
  }

  List<Account> returnFits() {
    // apex-specific (return, query fits)
    return [SELECT Id FROM Account];
  }

  List<Account> returnBreaks() {
    // apex-specific (return, query breaks)
    return [
      SELECT Id, Name, Industry
      FROM Account
      WHERE Name = 'Super Long Name That Will Break'
    ];
  }

  Boolean returnBinary() {
    // apex-specific (return, query breaks, binary)
    return [
        SELECT Id
        FROM Contact
        WHERE Name = 'Super Long Name That Will Break On Its Own'
      ]
      .size() > 0;
  }

  void sosl() {
    // apex-specific (SOSL RHS, fits)
    List<List<SObject>> results = [FIND 'Acme' IN ALL FIELDS RETURNING Account];
    // apex-specific (SOSL RHS, breaks)
    List<List<SObject>> results = [
      FIND 'Super Long Search Term'
      IN ALL FIELDS
      RETURNING Account(Id, Name), Contact(Id, LastName)
    ];
    // apex-specific (SOSL with [0] and .size() > 0)
    Boolean found =
      [
          FIND 'Super Long Search Term That Breaks'
          IN ALL FIELDS
          RETURNING Account(Id, Name)
        ][0]
        .size() > 0;
    // apex-specific (SOSL as only argument)
    processResults(
      [
        FIND 'Super Long Search Term That Breaks'
        IN ALL FIELDS
        RETURNING Account(Id, Name), Contact
      ]
    );
    // apex-specific (SOSL in for-loop)
    for (List<SObject> rows : [
      FIND 'Super Long Search Term That Breaks'
      IN ALL FIELDS
      RETURNING Account(Id, Name)
    ]) {
      System.debug(rows);
    }
  }
}
