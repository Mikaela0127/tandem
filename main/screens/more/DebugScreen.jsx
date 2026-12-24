import {
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useContext, useState } from 'react';
import { useNavigation } from '@react-navigation/native';
import { AppContext } from '../../app';
import { column } from '../../utils/tablet';
import { hairline, radius } from '../../utils/tokens';

export default function DebugScreen({ route }) {
  const { db, setScreens } = route.params;
  const { currentTheme } = useContext(AppContext);
  const [sqlCmd, setSqlCmd] = useState('');
  const [logs, setLogs] = useState([]);

  const addLog = (type, message) => {
    setLogs(prev => [
      { id: Date.now(), type, message, time: new Date().toLocaleTimeString() },
      ...prev,
    ]);
  };

  const navigation = useNavigation();

  return (
    <ScrollView
      style={{
        flex: 1,
        padding: 12,
        backgroundColor: currentTheme.backgroundColor,
      }}
      contentContainerStyle={column}
    >
      <Text style={{ fontSize: 25, color: currentTheme.textColor }} accessibilityRole="header">
        Debug Screen
      </Text>
      <Text style={{ color: currentTheme.textColor }}>
        If you don't know what you are doing here, press the red text below.
      </Text>
      <TouchableOpacity onPress={() => navigation.goBack()} accessibilityRole="button">
        <Text style={{ color: currentTheme.warningTextColor }}>
          Close debug menu
        </Text>
      </TouchableOpacity>

      <Text style={{ marginTop: 16, color: currentTheme.textColor }}>
        Run SQL cmd
      </Text>
      <TextInput
        style={{
          borderColor: currentTheme.borderColor,
          backgroundColor: currentTheme.inputBackground,
          color: currentTheme.textColor,
          borderWidth: hairline,
          borderRadius: radius.controlInner,
        }}
        placeholder="UPDATE works SET..."
        placeholderTextColor={currentTheme.placeholderColor}
        onChangeText={setSqlCmd}
        value={sqlCmd}
        accessibilityLabel="Run SQL cmd"
      />
      <TouchableOpacity
        onPress={async () => {
          addLog('cmd', `> ${sqlCmd}`);
          try {
            const res = await db.executeSql(sqlCmd);
            const rowsAffected = res[0]?.rowsAffected ?? 0;
            const rows = res[0]?.rows?._array ?? [];
            const rawResult = res[0]?.rows?.raw?.() ?? [];

            addLog('cmd', `> ${sqlCmd}`);

            const resultRows = rows.length > 0 ? rows : rawResult;

            if (resultRows.length > 0) {
              addLog('result', JSON.stringify(resultRows, null, 2));
            } else if (rowsAffected > 0) {
              addLog('success', `OK — ${rowsAffected} row(s) affected`);
            } else {
              addLog('success', 'OK — no rows returned or affected');
            }
          } catch (e) {
            addLog('error', e.message);
          }
        }}
        accessibilityRole="button"
      >
        <Text style={{ color: currentTheme.textColor }}>Execute SQL</Text>
      </TouchableOpacity>

      <View style={{ marginTop: 20 }}>
        <View
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <Text
            style={{
              fontSize: 16,
              fontWeight: '600',
              color: currentTheme.textColor,
            }}
            accessibilityRole="header"
          >
            Log
          </Text>
          {logs.length > 0 && (
            <TouchableOpacity onPress={() => setLogs([])} accessibilityRole="button">
              <Text
                style={{ color: currentTheme.secondaryTextColor, fontSize: 13 }}
              >
                Clear
              </Text>
            </TouchableOpacity>
          )}
        </View>

        <ScrollView
          style={{
            maxHeight: 300,
          }}
          nestedScrollEnabled
        >
          {logs.length === 0 ? (
            <Text
              style={{ color: currentTheme.secondaryTextColor, fontSize: 13 }}
            >
              No output yet...
            </Text>
          ) : (
            logs.map(log => (
              <View key={log.id} style={{ marginBottom: 6 }}>
                <Text
                  style={{
                    fontSize: 12,
                    color:
                      log.type === 'error'
                        ? currentTheme.warningTextColor
                        : log.type === 'success'
                        ? currentTheme.successColor
                        : log.type === 'cmd'
                        ? currentTheme.primaryColor
                        : currentTheme.textColor,
                  }}
                >
                  <Text style={{ color: currentTheme.secondaryTextColor }}>
                    [{log.time}]{' '}
                  </Text>
                  {log.message}
                </Text>
              </View>
            ))
          )}
        </ScrollView>
      </View>
    </ScrollView>
  );
}