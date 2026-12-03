// Frío Cars — módulo de sensores para diagnóstico de A/C (ESP32)
// Librerías: OneWire y DallasTemperature (Gestor de librerías de Arduino)
//
// Conexiones:
//   Transductor de ALTA (0-500 psi, salida 0,5-4,5 V) -> divisor -> GPIO34
//   Transductor de BAJA (0-150 psi, salida 0,5-4,5 V) -> divisor -> GPIO35
//   Divisor: señal --[10k]--+--[20k]-- GND   (el punto + va al GPIO)
//   Dos DS18B20 en GPIO4, con resistencia de 4,7k a 3V3
//   Transductores alimentados a 5 V. GND común con el ESP32.
// Usa transductores aptos para refrigerante R-134a.

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <OneWire.h>
#include <DallasTemperature.h>

const char* WIFI_NOMBRE = "TU_RED";
const char* WIFI_CLAVE  = "TU_CLAVE";
const char* URL         = "https://friocars-backend.onrender.com/api/sensores/lectura";
const char* SENSOR_KEY  = "LA_MISMA_CLAVE_DE_RENDER";

const int PIN_ALTA = 34, PIN_BAJA = 35, PIN_TEMP = 4;
const float PSI_MAX_ALTA = 500.0, PSI_MAX_BAJA = 150.0;
// Posición de cada DS18B20 en el bus: comprueba cuál es cuál en el monitor serie
const int IDX_EVAPORADOR = 0, IDX_AMBIENTE = 1;

OneWire bus(PIN_TEMP);
DallasTemperature temperaturas(&bus);

float leerPresion(int pin, float psiMax) {
  uint32_t suma = 0;
  for (int i = 0; i < 20; i++) { suma += analogReadMilliVolts(pin); delay(2); }
  float vSensor = (suma / 20.0) / 1000.0 * 1.5;   // deshace el divisor 10k/20k
  float psi = (vSensor - 0.5) / 4.0 * psiMax;
  return constrain(psi, 0.0, psiMax);
}

void setup() {
  Serial.begin(115200);
  temperaturas.begin();
  WiFi.begin(WIFI_NOMBRE, WIFI_CLAVE);
  while (WiFi.status() != WL_CONNECTED) { delay(500); Serial.print("."); }
  Serial.println("\nWiFi conectado");
}

void loop() {
  temperaturas.requestTemperatures();
  float evaporador = temperaturas.getTempCByIndex(IDX_EVAPORADOR);
  float ambiente = temperaturas.getTempCByIndex(IDX_AMBIENTE);
  float alta = leerPresion(PIN_ALTA, PSI_MAX_ALTA);
  float baja = leerPresion(PIN_BAJA, PSI_MAX_BAJA);

  char json[160];
  snprintf(json, sizeof(json),
    "{\"presion_alta\":%.1f,\"presion_baja\":%.1f,\"temp_evaporador\":%.1f,\"temp_ambiente\":%.1f}",
    alta, baja, evaporador, ambiente);
  Serial.println(json);

  if (evaporador == DEVICE_DISCONNECTED_C || ambiente == DEVICE_DISCONNECTED_C) {
    Serial.println("Revisa los DS18B20: no se envia");
  } else if (WiFi.status() == WL_CONNECTED) {
    WiFiClientSecure cliente;
    cliente.setInsecure();   // prototipo: no valida el certificado
    HTTPClient http;
    http.begin(cliente, URL);
    http.addHeader("Content-Type", "application/json");
    http.addHeader("x-sensor-key", SENSOR_KEY);
    Serial.println(http.POST(json));
    http.end();
  }
  delay(2000);
}
