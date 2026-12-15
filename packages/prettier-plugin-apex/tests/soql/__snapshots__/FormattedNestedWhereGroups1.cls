public class A {
  void issue762() {
    List<Foo__c> fooList = [
      SELECT
        Id,
        Field1__c,
        Field2__c,
        LookupOne__c,
        LookupTwo__c,
        LookupThree__r.Name,
        Field6__c,
        Field7__c
      FROM Foo__c
      WHERE
        Field2__c != 'Foo'
        AND Field8__c != :someValue
        AND LookupThree__r.SomeStatus__c != 'Bar'
        AND (LookupTwo__c IN :someIdSet OR LookupOne__c IN :someOtherIdSet)
    ];
  }

  void groupFitsOnOneLine() {
    List<Account> accounts = [
      SELECT Id
      FROM Account
      WHERE
        Name = 'Acme'
        AND (Type = 'Customer' OR Type = 'Partner')
        AND IsDeleted = FALSE
    ];
  }

  void longGroup() {
    List<Account> accounts = [
      SELECT Id
      FROM Account
      WHERE
        Name = 'Acme'
        AND (BillingCountry IN :someVeryLongCountryList
          OR ShippingCountry IN :anotherVeryLongCountryList)
    ];
  }

  void deeplyNestedGroup() {
    List<Account> accounts = [
      SELECT Id
      FROM Account
      WHERE
        Name = 'Acme'
        AND (BillingCountry IN :someVeryLongCountryList
          OR (ShippingCountry IN :anotherVeryLongCountryList
            AND ShippingState = 'CA'))
    ];
  }

  void notGroup() {
    List<Account> accounts = [
      SELECT Id
      FROM Account
      WHERE
        Name = 'Acme'
        AND (NOT (BillingCountry IN :someVeryLongCountryList
          OR ShippingCountry IN :anotherVeryLongCountryList))
    ];
  }

  void trailingCommentInGroup() {
    List<Account> accounts = [
      SELECT Id
      FROM Account
      WHERE
        Name = 'a'
        AND (Name = 'b'
          OR Name = 'c' // trailing
        )
        AND Id != NULL
    ];
  }

  void firstConditionBreaks() {
    List<Account> accounts = [
      SELECT Id
      FROM Account
      WHERE
        Name = 'a'
        AND (Id IN (
          SELECT AccountId
          FROM Contact
          WHERE Name = 'Some long contact name'
        )
          OR Name = 'Some other long account name')
    ];
  }

  void havingGroup() {
    List<AggregateResult> results = [
      SELECT LeadSource, COUNT(Name)
      FROM Lead
      GROUP BY LeadSource
      HAVING
        COUNT(Name) > 100
        AND (LeadSource = 'Some Long Lead Source Name'
          OR LeadSource = 'Another Long Lead Source')
    ];
  }
}
