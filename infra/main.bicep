// Math Explorer (play.math.chrisgriffis.co) infrastructure.
// Deploy into resource group rg-cgco-play-math:
//   az deployment group create -g rg-cgco-play-math -f infra/main.bicep -p customDomain=play.math.chrisgriffis.co

@description('Static Web App name.')
param name string = 'swa-play-math'

@description('Region for the Static Web App resource (content is served globally).')
@allowed([
  'westus2'
  'centralus'
  'eastus2'
  'westeurope'
  'eastasia'
])
param location string = 'westus2'

@description('Optional custom domain, e.g. play.math.chrisgriffis.co. Leave empty to skip. The DNS CNAME must already point at the default hostname.')
param customDomain string = ''

@description('Tags applied to every resource; family groups sites inside the single subscription.')
param tags object = {
  family: 'chrisgriffis.co'
  site: 'play.math'
}

resource swa 'Microsoft.Web/staticSites@2023-01-01' = {
  name: name
  location: location
  tags: tags
  sku: {
    name: 'Free'
    tier: 'Free'
  }
  properties: {}
}

resource domain 'Microsoft.Web/staticSites/customDomains@2023-01-01' = if (!empty(customDomain)) {
  parent: swa
  name: empty(customDomain) ? 'unused' : customDomain
  properties: {}
}

output defaultHostname string = swa.properties.defaultHostname
